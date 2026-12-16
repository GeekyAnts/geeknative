# geeknative-calendar

Device calendars, events, reminders, and attendees for a geeknative app. This mirrors expo-calendar. App Rust calls `geeknative_calendar::get_calendars`, `geeknative_calendar::create_event`, and the other methods in `geeknative.module.json`. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-calendar
```


| Function | What it does |
|---|---|
| `get_calendar_permissions(write_only) -> Result<PermissionResponse, PluginError>` | Reads calendar permission. `write_only` checks iOS write-only access. Android ignores it. |
| `request_calendar_permissions(write_only) -> Result<PermissionResponse, PluginError>` | Asks for calendar permission. `write_only` requests iOS write-only access. |
| `get_reminders_permissions() -> Result<PermissionResponse, PluginError>` | Reads reminder permission. Android and web return `unavailable`. |
| `request_reminders_permissions() -> Result<PermissionResponse, PluginError>` | Asks for reminder permission. Android and web return `unavailable`. |
| `get_calendars(entity_type) -> Result<Vec<CalendarRecord>, PluginError>` | Lists calendars. `entity_type` is `event` or `reminder` and is used on iOS. |
| `get_calendar(id) -> Result<CalendarRecord, PluginError>` | Loads one calendar. Missing ids return `not_found`. |
| `create_calendar(details) -> Result<CalendarRecord, PluginError>` | Creates a calendar and returns it. Write-only access cannot create calendars. |
| `update_calendar(id, patch) -> Result<(), PluginError>` | Updates a calendar. `Patch::Clear` removes `title`, `color`, `name`, or `time_zone`. |
| `delete_calendar(id) -> Result<(), PluginError>` | Deletes a calendar. |
| `get_default_calendar_sync() -> Result<CalendarRecord, PluginError>` | Returns the default calendar. Android and web return `unavailable`. |
| `present_picker() -> Result<Option<CalendarRecord>, PluginError>` | Presents the iOS calendar picker. Cancel resolves to `None`. Android and web return `unavailable`. |
| `get_sources_sync() -> Result<Vec<Source>, PluginError>` | Lists calendar sources. Android and web return `unavailable`. |
| `list_events(calendar_ids, start_date, end_date) -> Result<Vec<EventRecord>, PluginError>` | Lists events in `calendar_ids` that overlap `start_date` and `end_date`. |
| `list_calendar_events(calendar_id, start_date, end_date) -> Result<Vec<EventRecord>, PluginError>` | Lists events in one calendar that overlap `start_date` and `end_date`. |
| `get_event(id) -> Result<EventRecord, PluginError>` | Loads one event. Missing ids return `not_found`. |
| `create_event(calendar_id, details) -> Result<EventRecord, PluginError>` | Creates an event in `calendar_id` and returns it. |
| `update_event(id, patch, options) -> Result<(), PluginError>` | Updates an event. `options` selects one instance or the following instances. |
| `delete_event(id, options) -> Result<(), PluginError>` | Deletes an event. `options` selects one instance or the following instances. |
| `get_occurrence_sync(id, options) -> Result<EventRecord, PluginError>` | Returns one instance of a recurring event. `instance_start_date` picks the instance. |
| `get_attendees(event_id) -> Result<Vec<Attendee>, PluginError>` | Lists attendees on an event. |
| `create_attendee(event_id, attendee) -> Result<Attendee, PluginError>` | Adds an attendee. iOS and web return `unavailable`. Android needs `email`. |
| `update_attendee(id, attendee) -> Result<(), PluginError>` | Updates an attendee. iOS and web return `unavailable`. |
| `delete_attendee(id) -> Result<(), PluginError>` | Deletes an attendee. iOS and web return `unavailable`. |
| `add_event_with_form(calendar_id, options) -> Result<DialogEventResult, PluginError>` | Presents the system dialog to create an event in `calendar_id`. |
| `edit_event_in_calendar(event_id, options) -> Result<DialogEventResult, PluginError>` | Presents the system dialog to edit or delete an event. |
| `open_event_in_calendar(event_id, options) -> Result<OpenEventDialogResult, PluginError>` | Presents the system dialog to preview an event. |
| `get_extended_properties(event_id) -> Result<Vec<ExtendedProperty>, PluginError>` | Lists Android extended properties. iOS and web return `unavailable`. |
| `set_extended_property(event_id, name, value) -> Result<(), PluginError>` | Stores an Android extended property, replacing the same name. |
| `delete_extended_property(event_id, name) -> Result<bool, PluginError>` | Removes an Android extended property. Returns false when the name was not stored. |
| `list_reminders(calendar_id, start_date, end_date, status) -> Result<Vec<ReminderRecord>, PluginError>` | Lists reminders in one calendar. `status` is `completed` or `incomplete`. iOS only. |
| `get_reminder(id) -> Result<ReminderRecord, PluginError>` | Loads one reminder. Android and web return `unavailable`. |
| `create_reminder(calendar_id, details) -> Result<ReminderRecord, PluginError>` | Creates a reminder and returns it. Android and web return `unavailable`. |
| `update_reminder(id, patch) -> Result<(), PluginError>` | Updates a reminder. Android and web return `unavailable`. |
| `delete_reminder(id) -> Result<(), PluginError>` | Deletes a reminder. Android and web return `unavailable`. |
