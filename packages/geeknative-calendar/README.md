# geeknative-calendar

Device calendars, events, reminders, and attendees for a geeknative app. This mirrors expo-calendar. App Rust calls `geeknative_calendar::get_calendars`, `geeknative_calendar::create_event`, and the other methods in `geeknative.module.json`. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-calendar
```
