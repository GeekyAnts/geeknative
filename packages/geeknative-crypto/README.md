# geeknative-crypto

Hashes data, draws random bytes, makes UUID v4 identifiers, and encrypts with AES-GCM for a geeknative app. App Rust calls `geeknative_crypto::digest_string`, `geeknative_crypto::get_random_bytes`, `geeknative_crypto::random_uuid`, `geeknative_crypto::aes_encrypt`, and the other crypto functions. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`. This mirrors `expo-crypto`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-crypto
```


| Function | What it does |
|---|---|
| `digest(algorithm, data) -> Result<Vec<u8>, PluginError>` | Digests raw bytes. The result is the hash bytes. |
| `digest_string(algorithm, data, encoding) -> Result<String, PluginError>` | Digests a UTF-8 string. `encoding` defaults to hex. |
| `get_random_bytes(byte_count) -> Result<Vec<u8>, PluginError>` | Draws `byte_count` random bytes. The count is floored and must land in 0..=1024. |
| `get_random_bytes_async(byte_count) -> Result<Vec<u8>, PluginError>` | Draws `byte_count` random bytes. Same range as `get_random_bytes`. |
| `get_random_values(kind, length) -> Result<FilledArray, PluginError>` | Fills an integer array of `length` elements with random values. |
| `random_uuid() -> Result<String, PluginError>` | Returns a new UUID v4 string. |
| `generate_key(size) -> Result<EncryptionKey, PluginError>` | Generates an AES key. Omitted `size` is 256. 192 is unavailable on web. |
| `import_key(source) -> Result<EncryptionKey, PluginError>` | Imports an AES key from bytes, hex, or base64. The length must be 16, 24, or 32 bytes. |
| `key_bytes(key) -> Result<Vec<u8>, PluginError>` | Returns the raw bytes of `key`. |
| `key_encoded(key, encoding) -> Result<String, PluginError>` | Returns `key` as hex or base64. |
| `aes_encrypt(plaintext, key, options) -> Result<SealedData, PluginError>` | Encrypts with AES-GCM. iOS requires a 12-byte nonce and always uses a 16-byte tag. |
| `aes_decrypt(sealed, key, options) -> Result<EncodedOutput, PluginError>` | Decrypts AES-GCM sealed data. `output` defaults to raw bytes. |
| `sealed_from_combined(combined, iv_length, tag_length) -> Result<SealedData, PluginError>` | Splits `iv \|\| ciphertext \|\| tag`. `iv_length` defaults to 12 and `tag_length` to 16. |
| `sealed_from_parts(parts) -> Result<SealedData, PluginError>` | Builds sealed data from separate parts, or from ciphertext with the tag appended. |
| `sealed_ciphertext(sealed, encoding, include_tag) -> Result<EncodedOutput, PluginError>` | Returns the ciphertext. `include_tag` appends the authentication tag. |
| `sealed_combined(sealed, encoding) -> Result<EncodedOutput, PluginError>` | Returns `iv \|\| ciphertext \|\| tag`. Omitted encoding is raw bytes. |
| `sealed_iv(sealed, encoding) -> Result<EncodedOutput, PluginError>` | Returns the nonce. Omitted encoding is raw bytes. |
| `sealed_tag(sealed, encoding) -> Result<EncodedOutput, PluginError>` | Returns the authentication tag. Omitted encoding is raw bytes. |
