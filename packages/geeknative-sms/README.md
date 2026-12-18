# geeknative-sms

SMS composer for a geeknative app. App Rust calls `geeknative_sms::send_sms`. Cargo links this crate into `liblogic`. The host opens the system composer. It does not send a message by itself, and it does not read the SMS inbox.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-sms
```

`send_sms` returns `sent`, `cancelled`, or `unknown`. Android always returns `unknown` after the composer opens, because the platform does not report the result without restricted SMS permissions. iOS uses `MFMessageComposeViewController` and returns `sent` or `cancelled`. `failed` is an error. The iOS simulator cannot send, so `is_available` is false there. Web has no composer, so both calls return `unavailable`. Android keeps the first attachment. iOS attaches every file. An attachment needs a `uri`, `mime_type`, and `filename`.

| Function | What it does |
|---|---|
| `is_available() -> Result<bool, PluginError>` | True when this device can open an SMS composer. |
| `send_sms(addresses, message, options) -> Result<SmsResponse, PluginError>` | Opens the SMS composer with `addresses` and `message`. Does not send on its own. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:sms`, then `@geeknative/sms` on npm.
