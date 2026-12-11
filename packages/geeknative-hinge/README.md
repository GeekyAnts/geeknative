# geeknative-hinge

Foldable hinge angle and status for a geeknative app. App Rust calls `geeknative_hinge::get_hinge`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the hinge and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-hinge
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:hinge`, then `@geeknative/hinge` on npm.
