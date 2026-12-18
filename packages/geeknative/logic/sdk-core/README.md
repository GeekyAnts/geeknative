# geeknative-sdk-core

Shared plugin host between an app's `logic` crate and published `geeknative-*` capability crates.

The host is one process-wide slot in this crate. The app installs it at launch. A capability crate calls `invoke` on the same crate. Both must depend on the same version. Two copies of this crate do not see each other's slot.

## Publish

From `packages/geeknative/logic`, when the API changes:

```sh
cargo publish -p geeknative-sdk-core --dry-run
cargo publish -p geeknative-sdk-core
```

Capability crates pin that version in `geeknative.module.json` as `rust.sdkCore`. `geeknative add-package` refuses a package whose `sdkCore` does not match the app.
