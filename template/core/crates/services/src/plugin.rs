
//! Shared async plugin host bridge between `logic` and installed `geeknative-*` SDK crates.
#![allow(dead_code)]

use std::cell::RefCell;
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, OnceLock, RwLock};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Error returned when invoking a native platform SDK plugin.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginError {
    pub sdk: String,
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl std::fmt::Display for PluginError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.detail {
            Some(detail) if !detail.is_empty() => {
                write!(f, "{} [{}]: {} ({detail})", self.sdk, self.code, self.message)
            }
            _ => write!(f, "{} [{}]: {}", self.sdk, self.code, self.message),
        }
    }
}

impl std::error::Error for PluginError {}

/// Implemented by the UniFFI / WASM host adapter inside `glue.rs`, or by test mocks.
pub trait HostPlugin: Send + Sync {
    fn invoke(
        &self,
        sdk: String,
        method: String,
        payload_json: String,
    ) -> BoxFuture<'_, Result<String, String>>;
}

#[derive(Deserialize)]
struct PluginEnvelope {
    ok: bool,
    #[serde(default)]
    data: Value,
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    message: Option<String>,
    #[serde(default)]
    detail: Option<String>,
}

/// Encodes a successful plugin response envelope (`{"ok":true,"data":...}`).
pub fn ok_envelope<T: Serialize + ?Sized>(data: &T) -> String {
    match serde_json::to_value(data) {
        Ok(val) => json!({ "ok": true, "data": val }).to_string(),
        Err(err) => err_envelope("json_error", &err.to_string(), None),
    }
}

/// Encodes a failed plugin response envelope (`{"ok":false,"code":...,"message":...}`).
pub fn err_envelope(code: &str, message: &str, detail: Option<&str>) -> String {
    match detail.filter(|d| !d.is_empty()) {
        Some(d) => json!({ "ok": false, "code": code, "message": message, "detail": d }).to_string(),
        None => json!({ "ok": false, "code": code, "message": message }).to_string(),
    }
}

fn host_slot() -> &'static RwLock<Option<Arc<dyn HostPlugin>>> {
    static SLOT: OnceLock<RwLock<Option<Arc<dyn HostPlugin>>>> = OnceLock::new();
    SLOT.get_or_init(|| RwLock::new(None))
}

#[doc(hidden)]
pub fn install_plugin_host(host: Option<Arc<dyn HostPlugin>>) {
    *host_slot().write().unwrap() = host;
}

/// True when a host plugin bridge (or mock plugin on this thread) has been installed.
pub fn is_configured() -> bool {
    let has_thread_mock = THREAD_MOCKS.with(|slot| !slot.borrow().is_empty());
    has_thread_mock || host_slot().read().unwrap().is_some()
}

/// Invokes `method` on the registered platform `sdk` with a raw JSON payload string.
pub async fn invoke_raw(sdk: &str, method: &str, payload_json: &str) -> Result<Value, PluginError> {
    let thread_handler = THREAD_MOCKS.with(|slot| slot.borrow().get(sdk).cloned());
    if let Some(func) = thread_handler {
        return match func(method, payload_json) {
            Ok(data) => Ok(data),
            Err((code, message)) => Err(PluginError {
                sdk: sdk.to_string(),
                code,
                message,
                detail: None,
            }),
        };
    }
    let host = host_slot().read().unwrap().clone();
    let Some(host) = host else {
        return Err(PluginError {
            sdk: sdk.to_string(),
            code: "not_installed".to_string(),
            message: format!("SDK plugin '{sdk}' host is not configured"),
            detail: None,
        });
    };
    let raw = host
        .invoke(sdk.to_string(), method.to_string(), payload_json.to_string())
        .await
        .map_err(|reason| PluginError {
            sdk: sdk.to_string(),
            code: "transport".to_string(),
            message: reason,
            detail: None,
        })?;
    let envelope: PluginEnvelope = serde_json::from_str(&raw).map_err(|err| PluginError {
        sdk: sdk.to_string(),
        code: "invalid_response".to_string(),
        message: format!("invalid plugin envelope: {err}"),
        detail: Some(raw),
    })?;
    if envelope.ok {
        Ok(envelope.data)
    } else {
        Err(PluginError {
            sdk: sdk.to_string(),
            code: envelope.code.unwrap_or_else(|| "internal".to_string()),
            message: envelope
                .message
                .unwrap_or_else(|| "plugin invocation failed".to_string()),
            detail: envelope.detail,
        })
    }
}

/// Serializes `payload`, invokes `method` on `sdk`, and deserializes the JSON result into `Res`.
pub async fn invoke<Req, Res>(sdk: &str, method: &str, payload: &Req) -> Result<Res, PluginError>
where
    Req: Serialize + ?Sized,
    Res: DeserializeOwned,
{
    let payload_json = serde_json::to_string(payload).map_err(|err| PluginError {
        sdk: sdk.to_string(),
        code: "invalid_configuration".to_string(),
        message: err.to_string(),
        detail: None,
    })?;
    let value = invoke_raw(sdk, method, &payload_json).await?;
    serde_json::from_value(value).map_err(|err| PluginError {
        sdk: sdk.to_string(),
        code: "invalid_response".to_string(),
        message: err.to_string(),
        detail: None,
    })
}

type MockHandler = dyn Fn(&str, &str) -> Result<Value, (String, String)> + Send + Sync + 'static;

thread_local! {
    static THREAD_MOCKS: RefCell<HashMap<String, Arc<MockHandler>>> = RefCell::new(HashMap::new());
}

/// Registers a thread-isolated synchronous mock responder for `sdk` during `cargo test`.
pub fn install_mock_plugin<F>(sdk: &str, handler: F)
where
    F: Fn(&str, &str) -> Result<Value, (String, String)> + Send + Sync + 'static,
{
    let arc: Arc<MockHandler> = Arc::new(handler);
    THREAD_MOCKS.with(|slot| {
        slot.borrow_mut().insert(sdk.to_string(), arc);
    });
}

/// Clears mock plugin handlers registered on the current thread.
pub fn clear_mock_plugins() {
    THREAD_MOCKS.with(|slot| slot.borrow_mut().clear());
}
