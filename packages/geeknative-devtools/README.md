# geeknative-devtools

UI execution tracking for a geeknative app. Screens call the native `DevTools.track` API. Cargo links `geeknative-devtools` into `liblogic` so `snapshot`, `reset`, `pause`, and `resume` can read the same host collector.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-devtools
```
