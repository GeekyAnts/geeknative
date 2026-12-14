# geeknative-audio

Plays and records audio for a geeknative app. App Rust calls `geeknative_audio::create_audio_player`, `geeknative_audio::player_play`, `geeknative_audio::create_audio_recorder`, and the other audio functions. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`. This mirrors `expo-audio`. Background playback on iOS needs `UIBackgroundModes` `audio` in the app Info.plist. `set_audio_mode` still applies the audio session.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-audio
```
