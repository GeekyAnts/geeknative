//! In-memory blobs for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Byte length of one `chunks` piece. Matches the 64 KiB stream default used by expo-blob.
pub const CHUNK_SIZE: usize = 65_536;

/// A blob kept by the host. `mime_type` is the Blob `type` string.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Blob {
    pub id: String,
    pub size: u64,
    pub mime_type: String,
}

/// How string parts are stored, and the MIME type stamped on the blob.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlobOptions {
    pub mime_type: String,
    pub endings: String,
}

impl BlobOptions {
    /// Keep CR and LF as they were written. The MIME type starts empty.
    pub fn transparent() -> Self {
        Self { mime_type: String::new(), endings: "transparent".into() }
    }

    /// Turn CR, LF, and CRLF in string parts into LF. The MIME type starts empty.
    pub fn native() -> Self {
        Self { mime_type: String::new(), endings: "native".into() }
    }
}

/// One piece passed to [`create`].
pub enum BlobPart<'a> {
    Text(&'a str),
    Bytes(&'a [u8]),
    Blob(&'a Blob),
}

#[derive(Serialize)]
struct CreateRequest<'a> {
    parts: &'a [Value],
    #[serde(rename = "type")]
    mime_type: &'a str,
    endings: &'a str,
}

#[derive(Serialize)]
struct IdRequest<'a> {
    id: &'a str,
}

#[derive(Serialize)]
struct SliceRequest<'a> {
    id: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    start: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    end: Option<i64>,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    content_type: Option<&'a str>,
}

/// Builds a blob from text, bytes, and blobs the host already has.
pub async fn create(parts: &[BlobPart<'_>], options: &BlobOptions) -> Result<Blob, PluginError> {
    let mut encoded = Vec::with_capacity(parts.len());
    for part in parts {
        encoded.push(match part {
            BlobPart::Text(text) => json!({ "text": text }),
            BlobPart::Bytes(bytes) => json!({ "base64": encode_base64(bytes) }),
            BlobPart::Blob(blob) => json!({ "blob": blob.id }),
        });
    }
    invoke(
        "blob",
        "create",
        &CreateRequest {
            parts: &encoded,
            mime_type: &options.mime_type,
            endings: &options.endings,
        },
    )
    .await
}

impl Blob {
    /// A new blob holding `start..end`. Indexes follow the File API: negatives count from the end.
    pub async fn slice(
        &self,
        start: Option<i64>,
        end: Option<i64>,
        content_type: Option<&str>,
    ) -> Result<Blob, PluginError> {
        invoke(
            "blob",
            "slice",
            &SliceRequest { id: &self.id, start, end, content_type },
        )
        .await
    }

    /// UTF-8 text. Invalid sequences become U+FFFD.
    pub async fn text(&self) -> Result<String, PluginError> {
        invoke("blob", "text", &IdRequest { id: &self.id }).await
    }

    /// A copy of the bytes.
    pub async fn bytes(&self) -> Result<Vec<u8>, PluginError> {
        let encoded: String = invoke("blob", "bytes", &IdRequest { id: &self.id }).await?;
        decode_base64(&encoded).map_err(|message| PluginError {
            sdk: "blob".to_string(),
            code: "invalid_response".to_string(),
            message,
            detail: None,
        })
    }

    /// Drops the host entry. A later read is `not_found`.
    pub async fn release(&self) -> Result<(), PluginError> {
        invoke("blob", "release", &IdRequest { id: &self.id }).await
    }

    /// The bytes split into [`CHUNK_SIZE`] pieces, matching a blob `stream()` read.
    pub async fn chunks(&self) -> Result<Vec<Vec<u8>>, PluginError> {
        let bytes = self.bytes().await?;
        Ok(bytes.chunks(CHUNK_SIZE).map(|chunk| chunk.to_vec()).collect())
    }
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    let mut index = 0;
    while index < bytes.len() {
        let a = bytes[index] as u32;
        let b = if index + 1 < bytes.len() { bytes[index + 1] as u32 } else { 0 };
        let c = if index + 2 < bytes.len() { bytes[index + 2] as u32 } else { 0 };
        let triple = (a << 16) | (b << 8) | c;
        out.push(TABLE[((triple >> 18) & 63) as usize] as char);
        out.push(TABLE[((triple >> 12) & 63) as usize] as char);
        if index + 1 < bytes.len() {
            out.push(TABLE[((triple >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if index + 2 < bytes.len() {
            out.push(TABLE[(triple & 63) as usize] as char);
        } else {
            out.push('=');
        }
        index += 3;
    }
    out
}

fn decode_base64(text: &str) -> Result<Vec<u8>, String> {
    if text.len() % 4 != 0 {
        return Err("invalid base64".into());
    }
    let bytes = text.as_bytes();
    let mut padding = 0;
    while padding < bytes.len() && bytes[bytes.len() - 1 - padding] == b'=' {
        padding += 1;
    }
    if padding > 2 || bytes.iter().filter(|byte| **byte == b'=').count() != padding {
        return Err("invalid base64".into());
    }
    let mut out = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        let group = &bytes[index..index + 4];
        if group[0] == b'=' || group[1] == b'=' || (group[2] == b'=' && group[3] != b'=') {
            return Err("invalid base64".into());
        }
        if index + 4 < bytes.len() && (group[2] == b'=' || group[3] == b'=') {
            return Err("invalid base64".into());
        }
        let a = base64_value(group[0])?;
        let b = base64_value(group[1])?;
        let c = if group[2] == b'=' { 0 } else { base64_value(group[2])? };
        let d = if group[3] == b'=' { 0 } else { base64_value(group[3])? };
        out.push((a << 2) | (b >> 4));
        if group[2] != b'=' {
            out.push((b << 4) | (c >> 2));
        }
        if group[3] != b'=' {
            out.push((c << 6) | d);
        }
        index += 4;
    }
    Ok(out)
}

fn base64_value(byte: u8) -> Result<u8, String> {
    match byte {
        b'A'..=b'Z' => Ok(byte - b'A'),
        b'a'..=b'z' => Ok(byte - b'a' + 26),
        b'0'..=b'9' => Ok(byte - b'0' + 52),
        b'+' => Ok(62),
        b'/' => Ok(63),
        b'=' => Ok(0),
        _ => Err("invalid base64".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};

    struct MockGuard;

    impl MockGuard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }

    impl Drop for MockGuard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    fn sample() -> Blob {
        Blob { id: "1".into(), size: 2, mime_type: "text/plain".into() }
    }

    #[tokio::test]
    async fn create_sends_parts_type_and_endings() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |method, payload| {
            assert_eq!(method, "create");
            assert_eq!(
                payload,
                r#"{"parts":[{"text":"Hi"},{"base64":"Qg=="},{"blob":"7"}],"type":"text/plain","endings":"native"}"#
            );
            Ok(json!({ "id": "9", "size": 4, "mime_type": "text/plain" }))
        });
        let nested = Blob { id: "7".into(), size: 1, mime_type: String::new() };
        let mut options = BlobOptions::native();
        options.mime_type = "text/plain".into();
        let blob = create(
            &[BlobPart::Text("Hi"), BlobPart::Bytes(b"B"), BlobPart::Blob(&nested)],
            &options,
        )
        .await
        .unwrap();
        assert_eq!(blob.id, "9");
        assert_eq!(blob.size, 4);
        assert_eq!(blob.mime_type, "text/plain");
    }

    #[tokio::test]
    async fn transparent_options_keep_the_ending_name() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |method, payload| {
            assert_eq!(method, "create");
            assert_eq!(payload, r#"{"parts":[],"type":"","endings":"transparent"}"#);
            Ok(json!({ "id": "1", "size": 0, "mime_type": "" }))
        });
        let blob = create(&[], &BlobOptions::transparent()).await.unwrap();
        assert_eq!(blob.size, 0);
        assert_eq!(blob.mime_type, "");
    }

    #[tokio::test]
    async fn slice_omits_indexes_that_were_not_set() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |method, payload| {
            assert_eq!(method, "slice");
            assert_eq!(payload, r#"{"id":"1","start":-2,"type":"text/html"}"#);
            Ok(json!({ "id": "2", "size": 2, "mime_type": "text/html" }))
        });
        let sliced = sample().slice(Some(-2), None, Some("text/html")).await.unwrap();
        assert_eq!(sliced.id, "2");
        assert_eq!(sliced.mime_type, "text/html");
    }

    #[tokio::test]
    async fn slice_can_send_both_bounds() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |_method, payload| {
            assert_eq!(payload, r#"{"id":"1","start":0,"end":4}"#);
            Ok(json!({ "id": "3", "size": 4, "mime_type": "" }))
        });
        let sliced = sample().slice(Some(0), Some(4), None).await.unwrap();
        assert_eq!(sliced.size, 4);
    }

    #[tokio::test]
    async fn text_bytes_and_release_use_the_blob_id() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |method, payload| {
            assert_eq!(payload, r#"{"id":"1"}"#);
            Ok(match method {
                "text" => json!("Hi"),
                "bytes" => json!("SGk="),
                "release" => Value::Null,
                other => panic!("unexpected method {other}"),
            })
        });
        let blob = sample();
        assert_eq!(blob.text().await.unwrap(), "Hi");
        assert_eq!(blob.bytes().await.unwrap(), b"Hi");
        blob.release().await.unwrap();
    }

    #[tokio::test]
    async fn chunks_split_on_the_stream_size() {
        let _guard = MockGuard::install();
        let encoded = encode_base64(&vec![9u8; 65_537]);
        install_mock_plugin("blob", move |method, payload| {
            assert_eq!(method, "bytes");
            assert_eq!(payload, r#"{"id":"1"}"#);
            Ok(json!(encoded))
        });
        let chunks = sample().chunks().await.unwrap();
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[0].len(), CHUNK_SIZE);
        assert_eq!(chunks[1], vec![9]);
    }

    #[tokio::test]
    async fn an_empty_blob_streams_no_chunks() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |_method, _payload| Ok(json!("")));
        assert!(sample().chunks().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |_method, _payload| {
            Err(("type_error".into(), "Blob parts must be an array".into()))
        });
        let error = create(&[], &BlobOptions::transparent()).await.unwrap_err();
        assert_eq!(error.sdk, "blob");
        assert_eq!(error.code, "type_error");
        assert_eq!(error.message, "Blob parts must be an array");
    }

    #[tokio::test]
    async fn create_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = create(&[], &BlobOptions::native()).await.unwrap_err();
        assert_eq!(error.sdk, "blob");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn a_blob_without_an_id_is_rejected() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |_method, _payload| Ok(json!({ "size": 1, "mime_type": "" })));
        let error = create(&[], &BlobOptions::transparent()).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }

    #[tokio::test]
    async fn bytes_that_are_not_base64_are_rejected() {
        let _guard = MockGuard::install();
        install_mock_plugin("blob", |_method, _payload| Ok(json!("!!!!")));
        let error = sample().bytes().await.unwrap_err();
        assert_eq!(error.sdk, "blob");
        assert_eq!(error.code, "invalid_response");
    }
}
