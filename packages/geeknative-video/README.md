# geeknative-video

Video playback for a geeknative app. App Rust calls `geeknative_video::replace`, `play`, `pause`, and `get_status`. Cargo links this crate into `liblogic`. The screen places `VideoView` from this package. That view draws the player the plugin stores.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-video
```

`replace` takes an `http`, `https`, or `file` URI. Pass no URI to unload. Web also accepts a page-relative path or a `blob:` URL. `status` is `idle`, `loading`, `readyToPlay`, or `error`. `play` and `replay` need a source. Volume is `0.0` to `1.0`. Playback rate is `0.0` to `16.0`. `loop` repeats from the start. This is the core of Expo Video: one player, replace, play, pause, seek, and status. It does not cover DRM, subtitle tracks, or background playback.

Android streaming needs `INTERNET`. The library manifest merges it.

| Function | What it does |
|---|---|
| `replace(uri) -> Result<(), PluginError>` | Loads `uri`, or unloads the player when `uri` is `None`. |
| `play() -> Result<(), PluginError>` | Starts or resumes playback. Fails with `no_source` when nothing is loaded. |
| `pause() -> Result<(), PluginError>` | Pauses playback. |
| `replay() -> Result<(), PluginError>` | Seeks to the start and plays. |
| `seek_by(seconds) -> Result<(), PluginError>` | Moves the playhead by `seconds`. Negative values move backward. |
| `set_current_time(seconds) -> Result<(), PluginError>` | Moves the playhead to `seconds` from the start. |
| `set_volume(volume) -> Result<(), PluginError>` | Sets the volume. The host clamps it to `0.0...1.0`. Muting does not change this value. |
| `set_muted(muted) -> Result<(), PluginError>` | Mutes or unmutes. The stored volume stays the same. |
| `set_loop(repeating) -> Result<(), PluginError>` | Repeats from the start when the current source ends. |
| `set_playback_rate(rate) -> Result<(), PluginError>` | Sets the playback rate. The host clamps it to `0.0...16.0`. |
| `get_status() -> Result<VideoStatus, PluginError>` | The player snapshot. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:video`, then `@geeknative/video` on npm.
