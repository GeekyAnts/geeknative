//! Hashing, random bytes, UUID, and AES-GCM for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Hash function, matching `expo-crypto` `CryptoDigestAlgorithm` in snake_case.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DigestAlgorithm {
    Sha1,
    Sha256,
    Sha384,
    Sha512,
    Md5,
    Md2,
    Md4,
}

/// String form of a digest. Hex is the default.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DigestEncoding {
    #[default]
    Hex,
    Base64,
}

/// Integer typed array filled by `get_random_values`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntegerKind {
    Int8,
    Uint8,
    Uint8Clamped,
    Int16,
    Uint16,
    Int32,
    Uint32,
}

/// Bytes, or a base64 string. A string is base64, matching `expo-crypto` `BinaryInput`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum BinaryInput {
    Bytes(Vec<u8>),
    Base64(String),
}

/// AES key size in bits.
pub const AES_128: u16 = 128;
/// AES key size in bits.
pub const AES_192: u16 = 192;
/// AES key size in bits. This is the default from `generate_key`.
pub const AES_256: u16 = 256;

/// Raw AES key. `size` is 128, 192, or 256 bits.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EncryptionKey {
    pub size: u16,
    pub bytes: Vec<u8>,
}

/// AES-GCM sealed box. `ciphertext` does not include `tag`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SealedData {
    pub iv: Vec<u8>,
    pub ciphertext: Vec<u8>,
    pub tag: Vec<u8>,
    pub iv_size: u32,
    pub tag_size: u32,
    pub combined_size: u32,
}

/// Nonce for AES-GCM. Length is in bytes. The default length is 12.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Nonce {
    Length { length: i64 },
    Bytes { bytes: BinaryInput },
}

/// Options for `aes_encrypt`. Omitted nonce is 12 random bytes. Omitted tag length is 16.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AesEncryptOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nonce: Option<Nonce>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tag_length: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub additional_data: Option<BinaryInput>,
}

/// `bytes` is a JSON array. `base64` is a padded string.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OutputEncoding {
    #[default]
    Bytes,
    Base64,
}

/// Options for `aes_decrypt`. Omitted output is raw bytes.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AesDecryptOptions {
    #[serde(default)]
    pub output: OutputEncoding,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub additional_data: Option<BinaryInput>,
}

/// Bytes or a base64 string, selected by `OutputEncoding`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum EncodedOutput {
    Bytes(Vec<u8>),
    Base64(String),
}

/// `get_random_values` result. `values` are the filled integers.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct FilledArray {
    pub kind: IntegerKind,
    pub values: Vec<i64>,
}

/// Key material for `import_key`. A string is hex or base64.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum KeyImport {
    Bytes { bytes: BinaryInput },
    Encoded { encoded: String, encoding: DigestEncoding },
}

/// Separate parts, or ciphertext with the tag appended.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum SealedParts {
    Separate {
        iv: BinaryInput,
        ciphertext: BinaryInput,
        tag: BinaryInput,
    },
    Appended {
        iv: BinaryInput,
        ciphertext_with_tag: BinaryInput,
        #[serde(skip_serializing_if = "Option::is_none")]
        tag_length: Option<u8>,
    },
}

#[derive(Serialize)]
struct DigestRequest<'a> {
    algorithm: DigestAlgorithm,
    data: &'a BinaryInput,
}

#[derive(Serialize)]
struct DigestStringRequest<'a> {
    algorithm: DigestAlgorithm,
    data: &'a str,
    encoding: DigestEncoding,
}

#[derive(Serialize)]
struct ByteCountRequest {
    byte_count: u32,
}

#[derive(Serialize)]
struct RandomValuesRequest {
    kind: IntegerKind,
    length: u32,
}

#[derive(Serialize)]
struct GenerateKeyRequest {
    size: u16,
}

#[derive(Serialize)]
struct KeyRequest<'a> {
    key: &'a EncryptionKey,
}

#[derive(Serialize)]
struct KeyEncodedRequest<'a> {
    key: &'a EncryptionKey,
    encoding: DigestEncoding,
}

#[derive(Serialize)]
struct AesEncryptRequest<'a> {
    plaintext: &'a BinaryInput,
    key: &'a EncryptionKey,
    #[serde(skip_serializing_if = "Option::is_none")]
    nonce: Option<&'a Nonce>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tag_length: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    additional_data: Option<&'a BinaryInput>,
}

#[derive(Serialize)]
struct AesDecryptRequest<'a> {
    sealed: &'a SealedData,
    key: &'a EncryptionKey,
    output: OutputEncoding,
    #[serde(skip_serializing_if = "Option::is_none")]
    additional_data: Option<&'a BinaryInput>,
}

#[derive(Serialize)]
struct SealedFromCombinedRequest<'a> {
    combined: &'a BinaryInput,
    #[serde(skip_serializing_if = "Option::is_none")]
    iv_length: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tag_length: Option<i64>,
}

#[derive(Serialize)]
struct CiphertextRequest<'a> {
    sealed: &'a SealedData,
    encoding: OutputEncoding,
    include_tag: bool,
}

#[derive(Serialize)]
struct SealedEncodeRequest<'a> {
    sealed: &'a SealedData,
    encoding: OutputEncoding,
}

/// Digests raw bytes. The result is the hash bytes.
pub async fn digest(algorithm: DigestAlgorithm, data: &BinaryInput) -> Result<Vec<u8>, PluginError> {
    decode_binary(data)?;
    invoke("crypto", "digest", &DigestRequest { algorithm, data }).await
}

/// Digests a UTF-8 string. `encoding` defaults to hex.
pub async fn digest_string(
    algorithm: DigestAlgorithm,
    data: &str,
    encoding: Option<DigestEncoding>,
) -> Result<String, PluginError> {
    invoke(
        "crypto",
        "digest_string",
        &DigestStringRequest {
            algorithm,
            data,
            encoding: encoding.unwrap_or_default(),
        },
    )
    .await
}

/// Draws `byte_count` random bytes. The count is floored and must land in 0..=1024.
pub async fn get_random_bytes(byte_count: f64) -> Result<Vec<u8>, PluginError> {
    let byte_count = checked_byte_count(byte_count)?;
    invoke("crypto", "get_random_bytes", &ByteCountRequest { byte_count }).await
}

/// Draws `byte_count` random bytes. Same range as `get_random_bytes`.
pub async fn get_random_bytes_async(byte_count: f64) -> Result<Vec<u8>, PluginError> {
    let byte_count = checked_byte_count(byte_count)?;
    invoke("crypto", "get_random_bytes_async", &ByteCountRequest { byte_count }).await
}

/// Fills an integer array of `length` elements with random values.
pub async fn get_random_values(kind: IntegerKind, length: u32) -> Result<FilledArray, PluginError> {
    invoke("crypto", "get_random_values", &RandomValuesRequest { kind, length }).await
}

/// Returns a new UUID v4 string.
pub async fn random_uuid() -> Result<String, PluginError> {
    invoke("crypto", "random_uuid", &serde_json::json!({})).await
}

/// Generates an AES key. Omitted `size` is 256. 192 is unavailable on web.
pub async fn generate_key(size: Option<u16>) -> Result<EncryptionKey, PluginError> {
    let size = size.unwrap_or(AES_256);
    checked_key_size(size)?;
    invoke("crypto", "generate_key", &GenerateKeyRequest { size }).await
}

/// Imports an AES key from bytes, hex, or base64. The length must be 16, 24, or 32 bytes.
pub async fn import_key(source: &KeyImport) -> Result<EncryptionKey, PluginError> {
    let bytes = match source {
        KeyImport::Bytes { bytes } => decode_binary(bytes)?,
        KeyImport::Encoded { encoded, encoding } => decode_encoded(encoded, *encoding)?,
    };
    checked_key_size((bytes.len() * 8) as u16)?;
    invoke("crypto", "import_key", source).await
}

/// Returns the raw bytes of `key`.
pub async fn key_bytes(key: &EncryptionKey) -> Result<Vec<u8>, PluginError> {
    checked_key(key)?;
    invoke("crypto", "key_bytes", &KeyRequest { key }).await
}

/// Returns `key` as hex or base64.
pub async fn key_encoded(key: &EncryptionKey, encoding: DigestEncoding) -> Result<String, PluginError> {
    checked_key(key)?;
    invoke("crypto", "key_encoded", &KeyEncodedRequest { key, encoding }).await
}

/// Encrypts with AES-GCM. iOS requires a 12-byte nonce and always uses a 16-byte tag.
pub async fn aes_encrypt(
    plaintext: &BinaryInput,
    key: &EncryptionKey,
    options: Option<&AesEncryptOptions>,
) -> Result<SealedData, PluginError> {
    decode_binary(plaintext)?;
    checked_key(key)?;
    let options = options.cloned().unwrap_or_default();
    if let Some(length) = options.tag_length {
        checked_tag_length(length)?;
    }
    if let Some(Nonce::Bytes { bytes }) = &options.nonce {
        decode_binary(bytes)?;
    }
    if let Some(data) = &options.additional_data {
        decode_binary(data)?;
    }
    invoke(
        "crypto",
        "aes_encrypt",
        &AesEncryptRequest {
            plaintext,
            key,
            nonce: options.nonce.as_ref(),
            tag_length: options.tag_length,
            additional_data: options.additional_data.as_ref(),
        },
    )
    .await
}

/// Decrypts AES-GCM sealed data. `output` defaults to raw bytes.
pub async fn aes_decrypt(
    sealed: &SealedData,
    key: &EncryptionKey,
    options: Option<&AesDecryptOptions>,
) -> Result<EncodedOutput, PluginError> {
    checked_key(key)?;
    let options = options.cloned().unwrap_or_default();
    if let Some(data) = &options.additional_data {
        decode_binary(data)?;
    }
    invoke(
        "crypto",
        "aes_decrypt",
        &AesDecryptRequest {
            sealed,
            key,
            output: options.output,
            additional_data: options.additional_data.as_ref(),
        },
    )
    .await
}

/// Splits `iv || ciphertext || tag`. `iv_length` defaults to 12 and `tag_length` to 16.
pub async fn sealed_from_combined(
    combined: &BinaryInput,
    iv_length: Option<i64>,
    tag_length: Option<i64>,
) -> Result<SealedData, PluginError> {
    let bytes = decode_binary(combined)?;
    let iv_length = iv_length.unwrap_or(12);
    let tag_length = tag_length.unwrap_or(16);
    checked_sealed_lengths(bytes.len(), iv_length, tag_length)?;
    invoke(
        "crypto",
        "sealed_from_combined",
        &SealedFromCombinedRequest {
            combined,
            iv_length: Some(iv_length),
            tag_length: Some(tag_length),
        },
    )
    .await
}

/// Builds sealed data from separate parts, or from ciphertext with the tag appended.
pub async fn sealed_from_parts(parts: &SealedParts) -> Result<SealedData, PluginError> {
    match parts {
        SealedParts::Separate { iv, ciphertext, tag } => {
            let iv = decode_binary(iv)?;
            let ciphertext = decode_binary(ciphertext)?;
            let tag = decode_binary(tag)?;
            checked_sealed_lengths(iv.len() + ciphertext.len() + tag.len(), iv.len() as i64, tag.len() as i64)?;
        }
        SealedParts::Appended {
            iv,
            ciphertext_with_tag,
            tag_length,
        } => {
            let iv = decode_binary(iv)?;
            let combined = decode_binary(ciphertext_with_tag)?;
            let tag_length = tag_length.unwrap_or(16) as i64;
            checked_sealed_lengths(iv.len() + combined.len(), iv.len() as i64, tag_length)?;
        }
    }
    invoke("crypto", "sealed_from_parts", parts).await
}

/// Returns the ciphertext. `include_tag` appends the authentication tag.
pub async fn sealed_ciphertext(
    sealed: &SealedData,
    encoding: OutputEncoding,
    include_tag: bool,
) -> Result<EncodedOutput, PluginError> {
    invoke(
        "crypto",
        "sealed_ciphertext",
        &CiphertextRequest {
            sealed,
            encoding,
            include_tag,
        },
    )
    .await
}

/// Returns `iv || ciphertext || tag`. Omitted encoding is raw bytes.
pub async fn sealed_combined(
    sealed: &SealedData,
    encoding: Option<OutputEncoding>,
) -> Result<EncodedOutput, PluginError> {
    invoke(
        "crypto",
        "sealed_combined",
        &SealedEncodeRequest {
            sealed,
            encoding: encoding.unwrap_or_default(),
        },
    )
    .await
}

/// Returns the nonce. Omitted encoding is raw bytes.
pub async fn sealed_iv(
    sealed: &SealedData,
    encoding: Option<OutputEncoding>,
) -> Result<EncodedOutput, PluginError> {
    invoke(
        "crypto",
        "sealed_iv",
        &SealedEncodeRequest {
            sealed,
            encoding: encoding.unwrap_or_default(),
        },
    )
    .await
}

/// Returns the authentication tag. Omitted encoding is raw bytes.
pub async fn sealed_tag(
    sealed: &SealedData,
    encoding: Option<OutputEncoding>,
) -> Result<EncodedOutput, PluginError> {
    invoke(
        "crypto",
        "sealed_tag",
        &SealedEncodeRequest {
            sealed,
            encoding: encoding.unwrap_or_default(),
        },
    )
    .await
}

fn invalid_argument(message: &str) -> PluginError {
    PluginError {
        sdk: "crypto".to_string(),
        code: "invalid_argument".to_string(),
        message: message.to_string(),
        detail: None,
    }
}

fn invalid_sealed_data(message: &str) -> PluginError {
    PluginError {
        sdk: "crypto".to_string(),
        code: "invalid_sealed_data".to_string(),
        message: message.to_string(),
        detail: None,
    }
}

fn checked_byte_count(value: f64) -> Result<u32, PluginError> {
    if !value.is_finite() || value.floor() < 0.0 || value.floor() > 1024.0 {
        return Err(invalid_argument(
            "byte_count must be a number from 0 to 1024",
        ));
    }
    Ok(value.floor() as u32)
}

fn checked_key_size(size: u16) -> Result<(), PluginError> {
    if size == AES_128 || size == AES_192 || size == AES_256 {
        Ok(())
    } else {
        Err(invalid_argument("size must be 128, 192, or 256"))
    }
}

fn checked_key(key: &EncryptionKey) -> Result<(), PluginError> {
    checked_key_size(key.size)?;
    if key.bytes.len() * 8 != key.size as usize {
        return Err(invalid_argument("key bytes must match size"));
    }
    Ok(())
}

fn checked_tag_length(length: u8) -> Result<(), PluginError> {
    match length {
        4 | 8 | 12 | 13 | 14 | 15 | 16 => Ok(()),
        _ => Err(invalid_argument(
            "tag_length must be 4, 8, 12, 13, 14, 15, or 16",
        )),
    }
}

fn checked_sealed_lengths(total: usize, iv_length: i64, tag_length: i64) -> Result<(), PluginError> {
    if iv_length < 1 || tag_length < 1 || iv_length as usize + tag_length as usize > total {
        return Err(invalid_sealed_data(
            "sealed data is shorter than the iv and the tag",
        ));
    }
    let tag_length = u8::try_from(tag_length).unwrap_or(0);
    if checked_tag_length(tag_length).is_err() {
        return Err(invalid_sealed_data(
            "tag_length must be 4, 8, 12, 13, 14, 15, or 16",
        ));
    }
    Ok(())
}

fn decode_binary(input: &BinaryInput) -> Result<Vec<u8>, PluginError> {
    match input {
        BinaryInput::Bytes(bytes) => Ok(bytes.clone()),
        BinaryInput::Base64(text) => decode_base64(text),
    }
}

fn decode_encoded(text: &str, encoding: DigestEncoding) -> Result<Vec<u8>, PluginError> {
    match encoding {
        DigestEncoding::Hex => decode_hex(text),
        DigestEncoding::Base64 => decode_base64(text),
    }
}

fn decode_hex(text: &str) -> Result<Vec<u8>, PluginError> {
    if text.len() % 2 != 0 || !text.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(invalid_argument("hex encoding is invalid"));
    }
    let mut out = Vec::with_capacity(text.len() / 2);
    let bytes = text.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        let pair = std::str::from_utf8(&bytes[index..index + 2]).unwrap_or("");
        let value = u8::from_str_radix(pair, 16).map_err(|_| invalid_argument("hex encoding is invalid"))?;
        out.push(value);
        index += 2;
    }
    Ok(out)
}

fn decode_base64(text: &str) -> Result<Vec<u8>, PluginError> {
    fn value(byte: u8) -> Option<u8> {
        match byte {
            b'A'..=b'Z' => Some(byte - b'A'),
            b'a'..=b'z' => Some(byte - b'a' + 26),
            b'0'..=b'9' => Some(byte - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let trimmed = text.trim_end_matches('=');
    let padding = text.len() - trimmed.len();
    if padding > 2 || text.len() % 4 != 0 && padding != 0 {
        return Err(invalid_argument("base64 encoding is invalid"));
    }
    if text.as_bytes().iter().filter(|byte| **byte == b'=').count() != padding {
        return Err(invalid_argument("base64 encoding is invalid"));
    }
    let mut out = Vec::new();
    let bytes = trimmed.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        let remaining = bytes.len() - index;
        let take = remaining.min(4);
        if take == 1 {
            return Err(invalid_argument("base64 encoding is invalid"));
        }
        let mut chunk = [0u32; 4];
        for offset in 0..take {
            chunk[offset] = u32::from(
                value(bytes[index + offset]).ok_or_else(|| invalid_argument("base64 encoding is invalid"))?,
            );
        }
        out.push(((chunk[0] << 2) | (chunk[1] >> 4)) as u8);
        if take > 2 {
            out.push(((chunk[1] << 4) | (chunk[2] >> 2)) as u8);
        }
        if take > 3 {
            out.push(((chunk[2] << 6) | chunk[3]) as u8);
        }
        index += take;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::{json, Value};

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

    fn key() -> EncryptionKey {
        EncryptionKey {
            size: 256,
            bytes: vec![7; 32],
        }
    }

    #[tokio::test]
    async fn digest_string_sends_hex_and_returns_the_digest() {
        let _guard = MockGuard::install();
        install_mock_plugin("crypto", |method, payload| {
            assert_eq!(method, "digest_string");
            assert_eq!(
                payload,
                r#"{"algorithm":"sha256","data":"hello","encoding":"hex"}"#
            );
            Ok(json!("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"))
        });
        let digest = digest_string(DigestAlgorithm::Sha256, "hello", None).await.unwrap();
        assert_eq!(
            digest,
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        );
    }

    #[tokio::test]
    async fn get_random_bytes_floors_the_count() {
        let _guard = MockGuard::install();
        install_mock_plugin("crypto", |method, payload| {
            assert_eq!(method, "get_random_bytes");
            assert_eq!(payload, r#"{"byte_count":16}"#);
            Ok(json!(vec![1, 2, 3, 4]))
        });
        assert_eq!(get_random_bytes(16.9).await.unwrap(), vec![1, 2, 3, 4]);
    }

    #[tokio::test]
    async fn aes_encrypt_sends_the_key_nonce_and_tag_length() {
        let _guard = MockGuard::install();
        install_mock_plugin("crypto", |method, payload| {
            assert_eq!(method, "aes_encrypt");
            let body: Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["plaintext"], json!("aGVsbG8="));
            assert_eq!(body["key"]["size"], json!(256));
            assert_eq!(body["key"]["bytes"], json!(vec![7; 32]));
            assert_eq!(body["nonce"], json!({ "length": 12 }));
            assert_eq!(body["tag_length"], json!(16));
            assert!(body.get("additional_data").is_none());
            Ok(json!({
                "iv": [1, 2],
                "ciphertext": [3],
                "tag": [4, 5, 6, 7],
                "iv_size": 2,
                "tag_size": 4,
                "combined_size": 7
            }))
        });
        let sealed = aes_encrypt(
            &BinaryInput::Base64("aGVsbG8=".to_string()),
            &key(),
            Some(&AesEncryptOptions {
                nonce: Some(Nonce::Length { length: 12 }),
                tag_length: Some(16),
                additional_data: None,
            }),
        )
        .await
        .unwrap();
        assert_eq!(sealed.ciphertext, vec![3]);
        assert_eq!(sealed.combined_size, 7);
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("crypto", |_method, _payload| {
            Err((
                "decryption_failed".into(),
                "AES-GCM authentication failed".into(),
            ))
        });
        let error = digest_string(DigestAlgorithm::Sha256, "hello", None)
            .await
            .unwrap_err();
        assert_eq!(error.sdk, "crypto");
        assert_eq!(error.code, "decryption_failed");
        assert_eq!(error.message, "AES-GCM authentication failed");
    }

    #[tokio::test]
    async fn a_missing_host_is_not_installed() {
        let _guard = MockGuard::install();
        let error = random_uuid().await.unwrap_err();
        assert_eq!(error.sdk, "crypto");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_an_invalid_response() {
        let _guard = MockGuard::install();
        install_mock_plugin("crypto", |_method, _payload| Ok(json!("not-bytes")));
        let error = get_random_bytes(8.0).await.unwrap_err();
        assert_eq!(error.sdk, "crypto");
        assert_eq!(error.code, "invalid_response");
    }

    #[tokio::test]
    async fn a_bad_count_key_and_sealed_length_are_rejected_before_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("crypto", |_method, _payload| panic!("host should not be called"));
        assert_eq!(
            get_random_bytes(1025.0).await.unwrap_err().code,
            "invalid_argument"
        );
        assert_eq!(
            get_random_bytes_async(-1.0).await.unwrap_err().code,
            "invalid_argument"
        );
        assert_eq!(generate_key(Some(64)).await.unwrap_err().code, "invalid_argument");
        let error = import_key(&KeyImport::Bytes {
            bytes: BinaryInput::Bytes(vec![1, 2, 3]),
        })
        .await
        .unwrap_err();
        assert_eq!(error.sdk, "crypto");
        assert_eq!(error.code, "invalid_argument");
        assert_eq!(
            aes_encrypt(
                &BinaryInput::Bytes(vec![1]),
                &key(),
                Some(&AesEncryptOptions {
                    nonce: None,
                    tag_length: Some(7),
                    additional_data: None,
                }),
            )
            .await
            .unwrap_err()
            .code,
            "invalid_argument"
        );
        assert_eq!(
            sealed_from_combined(&BinaryInput::Bytes(vec![1, 2, 3]), Some(-1), None)
                .await
                .unwrap_err()
                .code,
            "invalid_sealed_data"
        );
    }
}
