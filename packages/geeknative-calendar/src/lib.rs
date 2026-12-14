//! Device calendars, events, reminders, and attendees for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! This mirrors expo-calendar. Dates are ISO 8601 strings. Fields are snake_case.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

const DATE_MESSAGE: &str =
    "JSON String could not be interpreted as a date. Expected format: YYYY-MM-DD'T'HH:mm:ss.sssZ";

/// A value the caller set, or an explicit JSON null that clears the field.
#[derive(Clone, Debug, PartialEq)]
pub enum Patch<T> {
    Absent,
    Clear,
    Set(T),
}

impl<T> Default for Patch<T> {
    fn default() -> Self {
        Self::Absent
    }
}

impl<T: Serialize> Serialize for Patch<T> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Absent | Self::Clear => serializer.serialize_none(),
            Self::Set(value) => value.serialize(serializer),
        }
    }
}

fn patch_absent<T>(patch: &Patch<T>) -> bool {
    matches!(patch, Patch::Absent)
}

/// When a permission grant ends. Expo uses `"never"` for calendar access.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PermissionExpiration {
    Never(String),
    Timestamp(i64),
}

/// Result of `get_calendar_permissions`, `request_calendar_permissions`, and the reminder pair.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PermissionResponse {
    pub can_ask_again: bool,
    pub expires: PermissionExpiration,
    pub granted: bool,
    pub status: String,
}

/// Account that owns a calendar. `source_type` is expo's `type`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Source {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub name: String,
    pub source_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_local_account: Option<bool>,
}

/// One calendar on the device.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CalendarRecord {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    pub source: Source,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calendar_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entity_type: Option<String>,
    pub allows_modifications: bool,
    #[serde(default)]
    pub allowed_availabilities: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_primary: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner_account: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_reminders: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_attendee_types: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_visible: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_synced: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_level: Option<String>,
}

/// Fields for `create_calendar`. Android needs `source` when the device has no local account.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct CalendarDetails {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<Source>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entity_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
}

/// Fields for `update_calendar`. `Patch::Clear` sends JSON null and removes that value.
#[derive(Clone, Debug, Default, Serialize)]
pub struct CalendarPatch {
    #[serde(skip_serializing_if = "patch_absent")]
    pub title: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub color: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub name: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub time_zone: Patch<String>,
}

/// Latitude and longitude for a location alarm.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Coords {
    pub latitude: f64,
    pub longitude: f64,
}

/// Place that can trigger an alarm.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AlarmLocation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coords: Option<Coords>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub proximity: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub radius: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

/// A reminder alarm. `relative_offset` is minutes from the start, negative meaning before.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Alarm {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub absolute_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relative_offset: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub structured_location: Option<AlarmLocation>,
}

/// One weekday in a recurrence rule. Sunday is `1`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DaysOfTheWeek {
    pub day_of_the_week: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub week_number: Option<i32>,
}

/// Recurrence rule. `frequency` is `daily`, `weekly`, `monthly`, or `yearly`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RecurrenceRule {
    pub frequency: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interval: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occurrence: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub days_of_the_week: Option<Vec<DaysOfTheWeek>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub days_of_the_month: Option<Vec<i32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub days_of_the_year: Option<Vec<i32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weeks_of_the_year: Option<Vec<i32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub months_of_the_year: Option<Vec<i32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_positions: Option<Vec<i32>>,
}

/// Which instance of a recurring event an update, delete, or occurrence call uses.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RecurringEventOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub future_events: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance_start_date: Option<String>,
}

/// Read-only organizer on an iOS event.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Organizer {
    pub is_current_user: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub role: String,
    pub status: String,
    pub attendee_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// One event. Dates are ISO 8601.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct EventRecord {
    pub id: String,
    pub calendar_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_time_zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub alarms: Vec<Alarm>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_rule: Option<RecurrenceRule>,
    pub start_date: String,
    pub end_date: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original_start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_detached: Option<bool>,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub availability: String,
    #[serde(default)]
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub creation_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_modified_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub organizer: Option<Organizer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub organizer_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_level: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guests_can_modify: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guests_can_invite_others: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guests_can_see_guests: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance_id: Option<String>,
}

/// Fields for `create_event`. `start_date` and `end_date` are required.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct EventDetails {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_time_zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alarms: Option<Vec<Alarm>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_rule: Option<RecurrenceRule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub availability: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all_day: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_level: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guests_can_modify: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guests_can_invite_others: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guests_can_see_guests: Option<bool>,
}

/// Fields for `update_event`. `Patch::Clear` sends JSON null and removes that value.
#[derive(Clone, Debug, Default, Serialize)]
pub struct EventPatch {
    #[serde(skip_serializing_if = "patch_absent")]
    pub title: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub location: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub time_zone: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub url: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub notes: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub alarms: Patch<Vec<Alarm>>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub recurrence_rule: Patch<RecurrenceRule>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub availability: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub start_date: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub end_date: Patch<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all_day: Option<bool>,
}

/// Options for the system create-event dialog.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct EventFormOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all_day: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alarms: Option<Vec<Alarm>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_rule: Option<RecurrenceRule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_new_activity_task: Option<bool>,
}

/// Options for the system edit dialog. `instance_start_date` picks a recurring instance.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct EditEventOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance_start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_new_activity_task: Option<bool>,
}

/// Options for the system preview dialog.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct OpenEventOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance_start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allows_editing: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allows_calendar_preview: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_new_activity_task: Option<bool>,
}

/// Result of creating or editing an event in the system dialog.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DialogEventResult {
    pub action: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
}

/// Result of previewing an event in the system dialog.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct OpenEventDialogResult {
    pub action: String,
}

/// One person or resource invited to an event. `attendee_type` is expo's `type`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Attendee {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_current_user: Option<bool>,
    pub name: String,
    pub role: String,
    pub status: String,
    pub attendee_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
}

/// Fields for `create_attendee` and `update_attendee`. Android create needs `email`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AttendeeInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attendee_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
}

/// Android extended property. A Google account name starts with `private:` or `shared:`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtendedProperty {
    pub name: String,
    pub value: String,
}

/// One reminder. iOS only.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ReminderRecord {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calendar_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub creation_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_modified_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alarms: Option<Vec<Alarm>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_rule: Option<RecurrenceRule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all_day: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completion_date: Option<String>,
}

/// Fields for `create_reminder`. A recurrence rule also needs `due_date`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ReminderDetails {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alarms: Option<Vec<Alarm>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_rule: Option<RecurrenceRule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all_day: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completion_date: Option<String>,
}

/// Fields for `update_reminder`. `Patch::Clear` sends JSON null and removes that value.
#[derive(Clone, Debug, Default, Serialize)]
pub struct ReminderPatch {
    #[serde(skip_serializing_if = "patch_absent")]
    pub title: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub location: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub time_zone: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub url: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub notes: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub alarms: Patch<Vec<Alarm>>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub recurrence_rule: Patch<RecurrenceRule>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub start_date: Patch<String>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub due_date: Patch<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed: Option<bool>,
    #[serde(skip_serializing_if = "patch_absent")]
    pub completion_date: Patch<String>,
}

#[derive(Serialize)]
struct WriteOnlyPayload {
    #[serde(skip_serializing_if = "Option::is_none")]
    write_only: Option<bool>,
}

#[derive(Serialize)]
struct EntityPayload<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    entity_type: Option<&'a str>,
}

#[derive(Serialize)]
struct IdPayload<'a> {
    id: &'a str,
}

#[derive(Serialize)]
struct ListEventsPayload<'a> {
    calendar_ids: &'a [String],
    start_date: &'a str,
    end_date: &'a str,
}

#[derive(Serialize)]
struct ListCalendarEventsPayload<'a> {
    calendar_id: &'a str,
    start_date: &'a str,
    end_date: &'a str,
}

#[derive(Serialize)]
struct CreateEventPayload<'a> {
    calendar_id: &'a str,
    #[serde(flatten)]
    details: &'a EventDetails,
}

#[derive(Serialize)]
struct OccurrencePayload<'a> {
    id: &'a str,
    #[serde(flatten)]
    options: &'a RecurringEventOptions,
}

#[derive(Serialize)]
struct UpdateEventPayload<'a> {
    id: &'a str,
    #[serde(flatten)]
    options: &'a RecurringEventOptions,
    #[serde(flatten)]
    patch: &'a EventPatch,
}

#[derive(Serialize)]
struct EventIdPayload<'a> {
    event_id: &'a str,
}

#[derive(Serialize)]
struct CreateAttendeePayload<'a> {
    event_id: &'a str,
    #[serde(flatten)]
    attendee: &'a AttendeeInput,
}

#[derive(Serialize)]
struct UpdateAttendeePayload<'a> {
    id: &'a str,
    #[serde(flatten)]
    attendee: &'a AttendeeInput,
}

#[derive(Serialize)]
struct FormPayload<'a> {
    calendar_id: &'a str,
    #[serde(flatten)]
    options: &'a EventFormOptions,
}

#[derive(Serialize)]
struct EditPayload<'a> {
    event_id: &'a str,
    #[serde(flatten)]
    options: &'a EditEventOptions,
}

#[derive(Serialize)]
struct OpenPayload<'a> {
    event_id: &'a str,
    #[serde(flatten)]
    options: &'a OpenEventOptions,
}

#[derive(Serialize)]
struct SetPropertyPayload<'a> {
    event_id: &'a str,
    name: &'a str,
    value: &'a str,
}

#[derive(Serialize)]
struct PropertyNamePayload<'a> {
    event_id: &'a str,
    name: &'a str,
}

#[derive(Serialize)]
struct ListRemindersPayload<'a> {
    calendar_id: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    start_date: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    end_date: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<&'a str>,
}

#[derive(Serialize)]
struct CreateReminderPayload<'a> {
    calendar_id: &'a str,
    #[serde(flatten)]
    details: &'a ReminderDetails,
}

#[derive(Serialize)]
struct UpdateReminderPayload<'a> {
    id: &'a str,
    #[serde(flatten)]
    patch: &'a ReminderPatch,
}

#[derive(Serialize)]
struct UpdateCalendarPayload<'a> {
    id: &'a str,
    #[serde(flatten)]
    patch: &'a CalendarPatch,
}

/// Reads calendar permission. `write_only` checks iOS write-only access. Android ignores it.
pub async fn get_calendar_permissions(write_only: Option<bool>) -> Result<PermissionResponse, PluginError> {
    invoke("calendar", "get_calendar_permissions", &WriteOnlyPayload { write_only }).await
}

/// Asks for calendar permission. `write_only` requests iOS write-only access.
pub async fn request_calendar_permissions(
    write_only: Option<bool>,
) -> Result<PermissionResponse, PluginError> {
    invoke("calendar", "request_calendar_permissions", &WriteOnlyPayload { write_only }).await
}

/// Reads reminder permission. Android and web return `unavailable`.
pub async fn get_reminders_permissions() -> Result<PermissionResponse, PluginError> {
    invoke("calendar", "get_reminders_permissions", &serde_json::json!({})).await
}

/// Asks for reminder permission. Android and web return `unavailable`.
pub async fn request_reminders_permissions() -> Result<PermissionResponse, PluginError> {
    invoke("calendar", "request_reminders_permissions", &serde_json::json!({})).await
}

/// Lists calendars. `entity_type` is `event` or `reminder` and is used on iOS.
pub async fn get_calendars(entity_type: Option<&str>) -> Result<Vec<CalendarRecord>, PluginError> {
    if let Some(value) = entity_type {
        require_entity(value)?;
    }
    invoke("calendar", "get_calendars", &EntityPayload { entity_type }).await
}

/// Loads one calendar. Missing ids return `not_found`.
pub async fn get_calendar(id: &str) -> Result<CalendarRecord, PluginError> {
    require_id(id, "CalendarId is required")?;
    invoke("calendar", "get_calendar", &IdPayload { id }).await
}

/// Creates a calendar and returns it. Write-only access cannot create calendars.
pub async fn create_calendar(details: &CalendarDetails) -> Result<CalendarRecord, PluginError> {
    if let Some(value) = details.entity_type.as_deref() {
        require_entity(value)?;
    }
    if let Some(zone) = details.time_zone.as_deref() {
        require_zone(zone)?;
    }
    invoke("calendar", "create_calendar", details).await
}

/// Updates a calendar. `Patch::Clear` removes `title`, `color`, `name`, or `time_zone`.
pub async fn update_calendar(id: &str, patch: &CalendarPatch) -> Result<(), PluginError> {
    require_id(id, "CalendarId is required")?;
    if let Patch::Set(zone) = &patch.time_zone {
        require_zone(zone)?;
    }
    invoke("calendar", "update_calendar", &UpdateCalendarPayload { id, patch }).await
}

/// Deletes a calendar.
pub async fn delete_calendar(id: &str) -> Result<(), PluginError> {
    require_id(id, "CalendarId is required")?;
    invoke("calendar", "delete_calendar", &IdPayload { id }).await
}

/// Returns the default calendar. Android and web return `unavailable`.
pub async fn get_default_calendar_sync() -> Result<CalendarRecord, PluginError> {
    invoke("calendar", "get_default_calendar_sync", &serde_json::json!({})).await
}

/// Presents the iOS calendar picker. Cancel resolves to `None`. Android and web return `unavailable`.
pub async fn present_picker() -> Result<Option<CalendarRecord>, PluginError> {
    invoke("calendar", "present_picker", &serde_json::json!({})).await
}

/// Lists calendar sources. Android and web return `unavailable`.
pub async fn get_sources_sync() -> Result<Vec<Source>, PluginError> {
    invoke("calendar", "get_sources_sync", &serde_json::json!({})).await
}

/// Lists events in `calendar_ids` that overlap `start_date` and `end_date`.
pub async fn list_events(
    calendar_ids: &[String],
    start_date: &str,
    end_date: &str,
) -> Result<Vec<EventRecord>, PluginError> {
    require_iso(start_date)?;
    require_iso(end_date)?;
    invoke(
        "calendar",
        "list_events",
        &ListEventsPayload {
            calendar_ids,
            start_date,
            end_date,
        },
    )
    .await
}

/// Lists events in one calendar that overlap `start_date` and `end_date`.
pub async fn list_calendar_events(
    calendar_id: &str,
    start_date: &str,
    end_date: &str,
) -> Result<Vec<EventRecord>, PluginError> {
    require_id(calendar_id, "CalendarId is required")?;
    require_iso(start_date)?;
    require_iso(end_date)?;
    invoke(
        "calendar",
        "list_calendar_events",
        &ListCalendarEventsPayload {
            calendar_id,
            start_date,
            end_date,
        },
    )
    .await
}

/// Loads one event. Missing ids return `not_found`.
pub async fn get_event(id: &str) -> Result<EventRecord, PluginError> {
    require_id(id, "Event Id is required")?;
    invoke("calendar", "get_event", &IdPayload { id }).await
}

/// Creates an event in `calendar_id` and returns it.
pub async fn create_event(calendar_id: &str, details: &EventDetails) -> Result<EventRecord, PluginError> {
    require_id(calendar_id, "CalendarId is required")?;
    let start = details
        .start_date
        .as_deref()
        .ok_or_else(|| invalid("Missing parameter: start_date"))?;
    let end = details
        .end_date
        .as_deref()
        .ok_or_else(|| invalid("Missing parameter: end_date"))?;
    require_iso(start)?;
    require_iso(end)?;
    check_event_details(details)?;
    invoke("calendar", "create_event", &CreateEventPayload { calendar_id, details }).await
}

/// Updates an event. `options` selects one instance or the following instances.
pub async fn update_event(
    id: &str,
    patch: &EventPatch,
    options: &RecurringEventOptions,
) -> Result<(), PluginError> {
    require_id(id, "Event Id is required")?;
    check_options(options)?;
    check_event_patch(patch)?;
    invoke("calendar", "update_event", &UpdateEventPayload { id, options, patch }).await
}

/// Deletes an event. `options` selects one instance or the following instances.
pub async fn delete_event(id: &str, options: &RecurringEventOptions) -> Result<(), PluginError> {
    require_id(id, "Event Id is required")?;
    check_options(options)?;
    invoke("calendar", "delete_event", &OccurrencePayload { id, options }).await
}

/// Returns one instance of a recurring event. `instance_start_date` picks the instance.
pub async fn get_occurrence_sync(
    id: &str,
    options: &RecurringEventOptions,
) -> Result<EventRecord, PluginError> {
    require_id(id, "Event Id is required")?;
    check_options(options)?;
    invoke("calendar", "get_occurrence_sync", &OccurrencePayload { id, options }).await
}

/// Lists attendees on an event.
pub async fn get_attendees(event_id: &str) -> Result<Vec<Attendee>, PluginError> {
    require_id(event_id, "Event Id is required")?;
    invoke("calendar", "get_attendees", &EventIdPayload { event_id }).await
}

/// Adds an attendee. iOS and web return `unavailable`. Android needs `email`.
pub async fn create_attendee(event_id: &str, attendee: &AttendeeInput) -> Result<Attendee, PluginError> {
    require_id(event_id, "Event Id is required")?;
    invoke("calendar", "create_attendee", &CreateAttendeePayload { event_id, attendee }).await
}

/// Updates an attendee. iOS and web return `unavailable`.
pub async fn update_attendee(id: &str, attendee: &AttendeeInput) -> Result<(), PluginError> {
    require_id(id, "Missing parameter: id")?;
    invoke("calendar", "update_attendee", &UpdateAttendeePayload { id, attendee }).await
}

/// Deletes an attendee. iOS and web return `unavailable`.
pub async fn delete_attendee(id: &str) -> Result<(), PluginError> {
    require_id(id, "Missing parameter: id")?;
    invoke("calendar", "delete_attendee", &IdPayload { id }).await
}

/// Presents the system dialog to create an event in `calendar_id`.
pub async fn add_event_with_form(
    calendar_id: &str,
    options: &EventFormOptions,
) -> Result<DialogEventResult, PluginError> {
    require_id(calendar_id, "CalendarId is required")?;
    if let Some(value) = options.start_date.as_deref() {
        require_iso(value)?;
    }
    if let Some(value) = options.end_date.as_deref() {
        require_iso(value)?;
    }
    if let Some(rule) = &options.recurrence_rule {
        check_rule(rule)?;
    }
    invoke("calendar", "add_event_with_form", &FormPayload { calendar_id, options }).await
}

/// Presents the system dialog to edit or delete an event.
pub async fn edit_event_in_calendar(
    event_id: &str,
    options: &EditEventOptions,
) -> Result<DialogEventResult, PluginError> {
    require_id(event_id, "Event Id is required")?;
    if let Some(value) = options.instance_start_date.as_deref() {
        require_iso(value)?;
    }
    invoke("calendar", "edit_event_in_calendar", &EditPayload { event_id, options }).await
}

/// Presents the system dialog to preview an event.
pub async fn open_event_in_calendar(
    event_id: &str,
    options: &OpenEventOptions,
) -> Result<OpenEventDialogResult, PluginError> {
    require_id(event_id, "Event Id is required")?;
    if let Some(value) = options.instance_start_date.as_deref() {
        require_iso(value)?;
    }
    invoke("calendar", "open_event_in_calendar", &OpenPayload { event_id, options }).await
}

/// Lists Android extended properties. iOS and web return `unavailable`.
pub async fn get_extended_properties(event_id: &str) -> Result<Vec<ExtendedProperty>, PluginError> {
    require_id(event_id, "Event Id is required")?;
    invoke("calendar", "get_extended_properties", &EventIdPayload { event_id }).await
}

/// Stores an Android extended property, replacing the same name.
pub async fn set_extended_property(event_id: &str, name: &str, value: &str) -> Result<(), PluginError> {
    require_id(event_id, "Event Id is required")?;
    if name.is_empty() {
        return Err(invalid("Missing parameter: name"));
    }
    invoke(
        "calendar",
        "set_extended_property",
        &SetPropertyPayload { event_id, name, value },
    )
    .await
}

/// Removes an Android extended property. Returns false when the name was not stored.
pub async fn delete_extended_property(event_id: &str, name: &str) -> Result<bool, PluginError> {
    require_id(event_id, "Event Id is required")?;
    if name.is_empty() {
        return Err(invalid("Missing parameter: name"));
    }
    invoke(
        "calendar",
        "delete_extended_property",
        &PropertyNamePayload { event_id, name },
    )
    .await
}

/// Lists reminders in one calendar. `status` is `completed` or `incomplete`. iOS only.
pub async fn list_reminders(
    calendar_id: &str,
    start_date: Option<&str>,
    end_date: Option<&str>,
    status: Option<&str>,
) -> Result<Vec<ReminderRecord>, PluginError> {
    require_id(calendar_id, "CalendarId is required")?;
    if let Some(value) = start_date {
        require_iso(value)?;
    }
    if let Some(value) = end_date {
        require_iso(value)?;
    }
    if let Some(value) = status {
        require_reminder_status(value)?;
    }
    invoke(
        "calendar",
        "list_reminders",
        &ListRemindersPayload {
            calendar_id,
            start_date,
            end_date,
            status,
        },
    )
    .await
}

/// Loads one reminder. Android and web return `unavailable`.
pub async fn get_reminder(id: &str) -> Result<ReminderRecord, PluginError> {
    require_id(id, "Missing parameter: id")?;
    invoke("calendar", "get_reminder", &IdPayload { id }).await
}

/// Creates a reminder and returns it. Android and web return `unavailable`.
pub async fn create_reminder(
    calendar_id: &str,
    details: &ReminderDetails,
) -> Result<ReminderRecord, PluginError> {
    require_id(calendar_id, "CalendarId is required")?;
    check_reminder_details(details)?;
    invoke(
        "calendar",
        "create_reminder",
        &CreateReminderPayload { calendar_id, details },
    )
    .await
}

/// Updates a reminder. Android and web return `unavailable`.
pub async fn update_reminder(id: &str, patch: &ReminderPatch) -> Result<(), PluginError> {
    require_id(id, "Missing parameter: id")?;
    check_reminder_patch(patch)?;
    invoke("calendar", "update_reminder", &UpdateReminderPayload { id, patch }).await
}

/// Deletes a reminder. Android and web return `unavailable`.
pub async fn delete_reminder(id: &str) -> Result<(), PluginError> {
    require_id(id, "Missing parameter: id")?;
    invoke("calendar", "delete_reminder", &IdPayload { id }).await
}

fn require_id(id: &str, message: &str) -> Result<(), PluginError> {
    if id.is_empty() {
        Err(invalid(message))
    } else {
        Ok(())
    }
}

fn require_entity(value: &str) -> Result<(), PluginError> {
    if value == "event" || value == "reminder" {
        Ok(())
    } else {
        Err(invalid(&format!("Calendar entityType {value} is not supported")))
    }
}

fn require_iso(value: &str) -> Result<(), PluginError> {
    if is_iso_date(value) {
        Ok(())
    } else {
        Err(invalid(DATE_MESSAGE))
    }
}

fn is_iso_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() < 10 {
        return false;
    }
    let date = bytes[0].is_ascii_digit()
        && bytes[1].is_ascii_digit()
        && bytes[2].is_ascii_digit()
        && bytes[3].is_ascii_digit()
        && bytes[4] == b'-'
        && bytes[5].is_ascii_digit()
        && bytes[6].is_ascii_digit()
        && bytes[7] == b'-'
        && bytes[8].is_ascii_digit()
        && bytes[9].is_ascii_digit();
    if !date {
        return false;
    }
    if bytes.len() == 10 {
        return true;
    }
    bytes.len() >= 20 && bytes[10] == b'T'
}

fn require_zone(value: &str) -> Result<(), PluginError> {
    if value.is_empty() || value.contains(' ') {
        Err(invalid(&format!("Invalid time zone: {value}")))
    } else {
        Ok(())
    }
}

fn require_reminder_status(value: &str) -> Result<(), PluginError> {
    if value == "completed" || value == "incomplete" {
        Ok(())
    } else {
        Err(invalid(&format!("`{value}` is not a valid reminder status")))
    }
}

fn check_rule(rule: &RecurrenceRule) -> Result<(), PluginError> {
    match rule.frequency.as_str() {
        "daily" | "weekly" | "monthly" | "yearly" => {}
        other => {
            return Err(invalid(&format!("`{other}` is not a valid frequency")));
        }
    }
    if let Some(end) = rule.end_date.as_deref() {
        require_iso(end)?;
    }
    if rule.occurrence.is_some() && rule.occurrence.unwrap() < 1 {
        return Err(invalid("occurrence must be at least 1"));
    }
    Ok(())
}

fn check_alarms(alarms: &[Alarm]) -> Result<(), PluginError> {
    for alarm in alarms {
        if let Some(date) = alarm.absolute_date.as_deref() {
            require_iso(date)?;
        }
        if let Some(method) = alarm.method.as_deref() {
            match method {
                "alarm" | "alert" | "default" | "email" | "sms" => {}
                other => return Err(invalid(&format!("`{other}` is not a valid alarm method"))),
            }
        }
    }
    Ok(())
}

fn check_event_details(details: &EventDetails) -> Result<(), PluginError> {
    if let Some(zone) = details.time_zone.as_deref() {
        require_zone(zone)?;
    }
    if let Some(zone) = details.end_time_zone.as_deref() {
        require_zone(zone)?;
    }
    if let Some(rule) = &details.recurrence_rule {
        check_rule(rule)?;
    }
    if let Some(alarms) = &details.alarms {
        check_alarms(alarms)?;
    }
    if let Some(value) = details.availability.as_deref() {
        require_availability(value)?;
    }
    Ok(())
}

fn check_event_patch(patch: &EventPatch) -> Result<(), PluginError> {
    if let Patch::Set(zone) = &patch.time_zone {
        require_zone(zone)?;
    }
    if let Patch::Set(value) = &patch.start_date {
        require_iso(value)?;
    }
    if let Patch::Set(value) = &patch.end_date {
        require_iso(value)?;
    }
    if let Patch::Clear = &patch.start_date {
        return Err(invalid("start_date cannot be null"));
    }
    if let Patch::Clear = &patch.end_date {
        return Err(invalid("end_date cannot be null"));
    }
    if let Patch::Set(rule) = &patch.recurrence_rule {
        check_rule(rule)?;
    }
    if let Patch::Set(alarms) = &patch.alarms {
        check_alarms(alarms)?;
    }
    if let Patch::Set(value) = &patch.availability {
        require_availability(value)?;
    }
    Ok(())
}

fn check_options(options: &RecurringEventOptions) -> Result<(), PluginError> {
    if let Some(value) = options.instance_start_date.as_deref() {
        require_iso(value)?;
    }
    Ok(())
}

fn check_reminder_details(details: &ReminderDetails) -> Result<(), PluginError> {
    if let Some(zone) = details.time_zone.as_deref() {
        require_zone(zone)?;
    }
    if let Some(value) = details.start_date.as_deref() {
        require_iso(value)?;
    }
    if let Some(value) = details.due_date.as_deref() {
        require_iso(value)?;
    }
    if let Some(value) = details.completion_date.as_deref() {
        require_iso(value)?;
    }
    if let Some(rule) = &details.recurrence_rule {
        check_rule(rule)?;
        if details.due_date.is_none() {
            return Err(invalid("A repeating reminder must have a due date."));
        }
    }
    if let Some(alarms) = &details.alarms {
        check_alarms(alarms)?;
    }
    Ok(())
}

fn check_reminder_patch(patch: &ReminderPatch) -> Result<(), PluginError> {
    if let Patch::Set(zone) = &patch.time_zone {
        require_zone(zone)?;
    }
    if let Patch::Set(value) = &patch.start_date {
        require_iso(value)?;
    }
    if let Patch::Set(value) = &patch.due_date {
        require_iso(value)?;
    }
    if let Patch::Set(value) = &patch.completion_date {
        require_iso(value)?;
    }
    if let Patch::Set(rule) = &patch.recurrence_rule {
        check_rule(rule)?;
    }
    if let Patch::Set(alarms) = &patch.alarms {
        check_alarms(alarms)?;
    }
    Ok(())
}

fn require_availability(value: &str) -> Result<(), PluginError> {
    match value {
        "busy" | "free" | "tentative" | "unavailable" | "notSupported" => Ok(()),
        other => Err(invalid(&format!("`{other}` is not a valid availability"))),
    }
}

fn invalid(message: &str) -> PluginError {
    PluginError {
        sdk: "calendar".into(),
        code: "invalid_payload".into(),
        message: message.into(),
        detail: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    struct Guard;
    impl Guard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }
    impl Drop for Guard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    fn event_json() -> serde_json::Value {
        json!({
            "id": "event-1",
            "calendar_id": "cal-1",
            "title": "Meet",
            "location": "Cafe",
            "notes": "",
            "alarms": [],
            "start_date": "2026-06-01T15:00:00.000Z",
            "end_date": "2026-06-01T16:00:00.000Z",
            "all_day": false,
            "availability": "busy",
            "status": "confirmed"
        })
    }

    #[tokio::test]
    async fn list_events_sends_ids_and_the_range() {
        let _guard = Guard::install();
        install_mock_plugin("calendar", |method, payload| {
            assert_eq!(method, "list_events");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["calendar_ids"], json!(["cal-1", "cal-2"]));
            assert_eq!(body["start_date"], "2026-06-01T00:00:00.000Z");
            assert_eq!(body["end_date"], "2026-06-02T00:00:00.000Z");
            assert!(body.get("future_events").is_none());
            Ok(json!([event_json()]))
        });
        let events = list_events(
            &["cal-1".into(), "cal-2".into()],
            "2026-06-01T00:00:00.000Z",
            "2026-06-02T00:00:00.000Z",
        )
        .await
        .unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].id, "event-1");
        assert_eq!(events[0].title, "Meet");
        assert_eq!(events[0].location.as_deref(), Some("Cafe"));
    }

    #[tokio::test]
    async fn create_event_returns_the_saved_event() {
        let _guard = Guard::install();
        install_mock_plugin("calendar", |method, payload| {
            assert_eq!(method, "create_event");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["calendar_id"], "cal-1");
            assert_eq!(body["title"], "Meet");
            assert_eq!(body["start_date"], "2026-06-01T15:00:00.000Z");
            assert_eq!(body["end_date"], "2026-06-01T16:00:00.000Z");
            assert!(body.get("notes").is_none());
            Ok(event_json())
        });
        let event = create_event(
            "cal-1",
            &EventDetails {
                title: Some("Meet".into()),
                start_date: Some("2026-06-01T15:00:00.000Z".into()),
                end_date: Some("2026-06-01T16:00:00.000Z".into()),
                ..EventDetails::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(event.calendar_id, "cal-1");
        assert_eq!(event.status, "confirmed");
    }

    #[tokio::test]
    async fn update_event_sends_null_when_a_field_is_cleared() {
        let _guard = Guard::install();
        install_mock_plugin("calendar", |method, payload| {
            assert_eq!(method, "update_event");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["id"], "event-1");
            assert!(body["location"].is_null());
            assert_eq!(body["title"], "Later");
            assert_eq!(body["future_events"], true);
            Ok(json!(null))
        });
        update_event(
            "event-1",
            &EventPatch {
                title: Patch::Set("Later".into()),
                location: Patch::Clear,
                ..EventPatch::default()
            },
            &RecurringEventOptions {
                future_events: Some(true),
                instance_start_date: None,
            },
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn host_permission_error_keeps_the_calendar_sdk() {
        let _guard = Guard::install();
        install_mock_plugin("calendar", |method, _payload| {
            assert_eq!(method, "get_calendar");
            Err((
                "permission_denied".into(),
                "calendar permission is required to do this operation".into(),
            ))
        });
        let error = get_calendar("cal-1").await.unwrap_err();
        assert_eq!(error.sdk, "calendar");
        assert_eq!(error.code, "permission_denied");
        assert_eq!(error.message, "calendar permission is required to do this operation");
    }

    #[tokio::test]
    async fn missing_host_is_not_installed() {
        let _guard = Guard::install();
        let error = get_calendars(Some("event")).await.unwrap_err();
        assert_eq!(error.sdk, "calendar");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_invalid_response() {
        let _guard = Guard::install();
        install_mock_plugin("calendar", |_method, _payload| Ok(json!("nope")));
        let error = get_calendars(None).await.unwrap_err();
        assert_eq!(error.sdk, "calendar");
        assert_eq!(error.code, "invalid_response");
    }

    #[tokio::test]
    async fn get_calendars_sends_entity_type() {
        let _guard = Guard::install();
        install_mock_plugin("calendar", |method, payload| {
            assert_eq!(method, "get_calendars");
            assert_eq!(payload, r#"{"entity_type":"event"}"#);
            Ok(json!([]))
        });
        let calendars = get_calendars(Some("event")).await.unwrap();
        assert!(calendars.is_empty());
    }
}
