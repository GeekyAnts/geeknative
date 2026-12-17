
use serde::de::DeserializeOwned;
use serde::Serialize;

use super::{state, HttpHeader, RawHttpRequest, RawHttpResponse, SdkError};

/// True when both a host HTTP transport and `api_base_url` are configured.
pub fn is_configured() -> bool {
    let guard = state().read().unwrap();
    guard.http.is_some()
        && guard
            .config
            .api_base_url
            .as_deref()
            .is_some_and(|u| !u.is_empty())
}

pub fn get(path: &str) -> RequestBuilder {
    RequestBuilder::new("GET", path)
}

pub fn post(path: &str) -> RequestBuilder {
    RequestBuilder::new("POST", path)
}

pub fn put(path: &str) -> RequestBuilder {
    RequestBuilder::new("PUT", path)
}

pub fn patch(path: &str) -> RequestBuilder {
    RequestBuilder::new("PATCH", path)
}

pub fn delete(path: &str) -> RequestBuilder {
    RequestBuilder::new("DELETE", path)
}

/// Encodes a single URL path segment using RFC 3986 ASCII unreserved characters (`A-Za-z0-9-._~`).
pub fn encode_path_segment(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Encodes a query key or value matching `URLSearchParams` (` ` -> `+`, `+` -> `%2B`, `@` -> `%40`).
pub fn encode_query_component(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b' ' => out.push('+'),
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'*' => {
                out.push(byte as char);
            }
            other => out.push_str(&format!("%{other:02X}")),
        }
    }
    out
}

pub struct RequestBuilder {
    method: String,
    path: String,
    path_params: Vec<(String, String)>,
    query_params: Vec<(String, String)>,
    headers: Vec<HttpHeader>,
    body: Result<Option<String>, SdkError>,
}

impl RequestBuilder {
    pub fn new(method: &str, path: &str) -> Self {
        Self {
            method: method.to_uppercase(),
            path: path.to_string(),
            path_params: Vec::new(),
            query_params: Vec::new(),
            headers: Vec::new(),
            body: Ok(None),
        }
    }

    /// Replaces `{name}` in the request path with the RFC 3986 percent-encoded value.
    pub fn path_param(mut self, name: &str, value: impl ToString) -> Self {
        self.path_params.push((name.to_string(), value.to_string()));
        self
    }

    /// Appends a query parameter (`?name=value`).
    pub fn query(mut self, name: &str, value: impl ToString) -> Self {
        self.query_params.push((name.to_string(), value.to_string()));
        self
    }

    /// Appends a query parameter only when `value` is `Some`.
    pub fn query_opt<T: ToString>(self, name: &str, value: Option<T>) -> Self {
        match value {
            Some(v) => self.query(name, v),
            None => self,
        }
    }

    /// Sets or appends an HTTP request header.
    pub fn header(mut self, name: &str, value: impl Into<String>) -> Self {
        self.headers.push(HttpHeader {
            name: name.to_string(),
            value: value.into(),
        });
        self
    }

    /// Sets a raw text body.
    pub fn text_body(mut self, body: impl Into<String>) -> Self {
        self.body = Ok(Some(body.into()));
        self
    }

    /// Serializes `value` as JSON and sets `Content-Type: application/json` if not already set.
    pub fn json<T: Serialize + ?Sized>(mut self, value: &T) -> Self {
        match serde_json::to_string(value) {
            Ok(encoded) => {
                if !self
                    .headers
                    .iter()
                    .any(|h| h.name.eq_ignore_ascii_case("content-type"))
                {
                    self.headers.push(HttpHeader {
                        name: "Content-Type".into(),
                        value: "application/json".into(),
                    });
                }
                self.body = Ok(Some(encoded));
            }
            Err(err) => {
                self.body = Err(SdkError::Json {
                    reason: err.to_string(),
                });
            }
        }
        self
    }

    pub fn build_url(&self, base_url: Option<&str>) -> Result<String, SdkError> {
        let mut resolved_path = self.path.clone();
        for (name, value) in &self.path_params {
            let placeholder = format!("{{{name}}}");
            resolved_path = resolved_path.replace(&placeholder, &encode_path_segment(value));
        }

        let full = if resolved_path.starts_with("http://")
            || resolved_path.starts_with("https://")
        {
            resolved_path
        } else {
            let base = base_url.filter(|b| !b.is_empty()).ok_or_else(|| {
                SdkError::NotConfigured {
                    detail: "apiBaseUrl is not set in SdkConfig".into(),
                }
            })?;
            let trimmed_base = base.trim_end_matches('/');
            let suffix = if resolved_path.starts_with('/') {
                resolved_path
            } else {
                format!("/{resolved_path}")
            };
            format!("{trimmed_base}{suffix}")
        };

        if self.query_params.is_empty() {
            return Ok(full);
        }
        let qs = self
            .query_params
            .iter()
            .map(|(k, v)| format!("{}={}", encode_query_component(k), encode_query_component(v)))
            .collect::<Vec<_>>()
            .join("&");
        let sep = if full.contains('?') { '&' } else { '?' };
        Ok(format!("{full}{sep}{qs}"))
    }

    async fn send_inner(mut self) -> Result<RawHttpResponse, SdkError> {
        let (driver, base_url, token) = {
            let guard = state().read().unwrap();
            (
                guard.http.clone(),
                guard.config.api_base_url.clone(),
                guard.auth_token.clone(),
            )
        };
        let driver = driver.ok_or_else(|| SdkError::NotConfigured {
            detail: "HTTP transport has not been initialized".into(),
        })?;
        let url = self.build_url(base_url.as_deref())?;
        let body = self.body?;
        if let Some(token) = token {
            if !self
                .headers
                .iter()
                .any(|h| h.name.eq_ignore_ascii_case("authorization"))
            {
                self.headers.push(HttpHeader {
                    name: "Authorization".into(),
                    value: format!("Bearer {token}"),
                });
            }
        }
        let req = RawHttpRequest {
            method: self.method,
            url,
            headers: self.headers,
            body,
        };
        let response = driver
            .execute(req)
            .await
            .map_err(|reason| SdkError::Transport { reason })?;
        if !(200..300).contains(&response.status) {
            return Err(SdkError::HttpStatus {
                status: response.status,
                body: response.body,
            });
        }
        Ok(response)
    }

    /// Sends the request and checks that the HTTP status is `200..=299`.
    /// Synchronous so `#[track_caller]` records the call in `logic/src`, which async functions cannot.
    #[track_caller]
    pub fn send(self) -> impl std::future::Future<Output = Result<RawHttpResponse, SdkError>> + Send {
        let site = super::here();
        async move {
            let result = self.send_inner().await;
            if let Err(err) = &result {
                super::report_at(site, err);
            }
            result
        }
    }

    /// Sends the request and expects no body (e.g. `204 No Content`).
    #[track_caller]
    pub fn send_empty(self) -> impl std::future::Future<Output = Result<(), SdkError>> + Send {
        let site = super::here();
        async move {
            let result = self.send_inner().await.map(|_| ());
            if let Err(err) = &result {
                super::report_at(site, err);
            }
            result
        }
    }

    /// Sends the request and deserializes the JSON response body into `T`.
    #[track_caller]
    pub fn send_json<T: DeserializeOwned + Send>(self) -> impl std::future::Future<Output = Result<T, SdkError>> + Send {
        let site = super::here();
        async move {
            let response = match self.send_inner().await {
                Ok(response) => response,
                Err(err) => {
                    super::report_at(site, &err);
                    return Err(err);
                }
            };
            let parsed = serde_json::from_str::<T>(&response.body).map_err(|err| SdkError::Json {
                reason: err.to_string(),
            });
            if let Err(err) = &parsed {
                super::report_at(site, err);
            }
            parsed
        }
    }
}
