# geeknative-crypto

Hashes data, draws random bytes, makes UUID v4 identifiers, and encrypts with AES-GCM for a geeknative app. App Rust calls `geeknative_crypto::digest_string`, `geeknative_crypto::get_random_bytes`, `geeknative_crypto::random_uuid`, `geeknative_crypto::aes_encrypt`, and the other crypto functions. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`. This mirrors `expo-crypto`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-crypto
```
