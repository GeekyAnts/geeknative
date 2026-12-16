# geeknative-speech

Text to speech for a geeknative app. App Rust calls `geeknative_speech::speak`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts speak through `AVSpeechSynthesizer`, `TextToSpeech`, and `speechSynthesis`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-speech
```

`speak` queues the utterance. `stop` clears the queue. `is_speaking` stays true while speech is paused. `pause` and `resume` work on iOS and web. Android returns `unavailable` for those two, which is the same limit as Expo Speech. Android rejects text longer than `TextToSpeech.getMaxSpeechInputLength()` (4000). Web rejects text longer than 32767 characters. Pitch `1` and rate `1` are the normal voice. There are no speaking callbacks. Poll `is_speaking`.

| Function | What it does |
|---|---|
| `speak(text, options) -> Result<(), PluginError>` | Speaks `text`, queueing it behind anything already speaking. |
| `stop() -> Result<(), PluginError>` | Stops speech and drops the queue. |
| `pause() -> Result<(), PluginError>` | Pauses the current utterance. Android returns `unavailable`. |
| `resume() -> Result<(), PluginError>` | Continues a paused utterance. Android returns `unavailable`. |
| `is_speaking() -> Result<bool, PluginError>` | True while an utterance is speaking or paused. |
| `get_voices() -> Result<Vec<Voice>, PluginError>` | Voices installed on the device. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:speech`, then `@geeknative/speech` on npm.
