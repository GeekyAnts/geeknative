//! Device contacts for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`. This mirrors expo-contacts. Fields are snake_case.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// When a permission grant ends. Expo uses `"never"` for contacts access.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PermissionExpiration {
    Never(String),
    Timestamp(i64),
}

/// Result of `get_permissions` and `request_permissions`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PermissionResponse {
    pub can_ask_again: bool,
    pub expires: PermissionExpiration,
    pub granted: bool,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_privileges: Option<String>,
}

/// A contact id, the result of `create`, `get_all`, and the pickers.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ContactRef {
    pub id: String,
}

/// A container id from `get_containers` and `get_default_container`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ContainerRef {
    pub id: String,
}

/// A group id from `create_group` and `get_groups`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct GroupRef {
    pub id: String,
}

/// Day, month, and year. Month is 1 through 12.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DateParts {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub day: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub month: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

/// A phone number on a contact.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Phone {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub digits: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub country_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_primary: Option<bool>,
}

/// An email address on a contact.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Email {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_primary: Option<bool>,
}

/// A postal address on a contact.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Address {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub street: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub city: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub postal_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub country: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub iso_country_code: Option<String>,
}

/// An instant-message address on a contact.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ImAddress {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
}

/// A relation on a contact.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Relation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

/// A URL on a contact.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct UrlAddress {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// An extra name. iOS only.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ExtraName {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

/// A social profile. iOS only.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct SocialProfile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// A contact photo. `uri` is a file or content URL.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ContactImage {
    pub uri: String,
}

/// Fields written by `create`, `patch`, and `update`, and returned by `get_details`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ContactRecord {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contact_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub given_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub family_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub middle_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub full_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nickname: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prefix: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suffix: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phonetic_given_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phonetic_family_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phonetic_middle_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phonetic_company_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub company: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub job_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub department: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub maiden_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub birthday: Option<DateParts>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub non_gregorian_birthday: Option<DateParts>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_favourite: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<ContactImage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phones: Option<Vec<Phone>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emails: Option<Vec<Email>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub addresses: Option<Vec<Address>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dates: Option<Vec<DateParts>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_names: Option<Vec<ExtraName>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub im_addresses: Option<Vec<ImAddress>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relations: Option<Vec<Relation>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub social_profiles: Option<Vec<SocialProfile>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url_addresses: Option<Vec<UrlAddress>>,
}

/// Options for `get_all` and `get_all_details`. `sort_order` matches `ContactsSortOrder`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ContactQuery {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort_order: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw_contacts: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fields: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub container_id: Option<String>,
}

/// Reads and writes the device address book. This mirrors expo-contacts.
pub async fn get_permissions() -> Result<PermissionResponse, PluginError> {
    invoke("contacts", "get_permissions", &json!({})).await
}

/// Asks for contacts access and returns the same shape as `get_permissions`.
pub async fn request_permissions() -> Result<PermissionResponse, PluginError> {
    invoke("contacts", "request_permissions", &json!({})).await
}

/// Whether the iOS contact access button can be shown.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("contacts", "is_available", &json!({})).await
}

/// Creates a contact and returns its id.
pub async fn create(contact: &ContactRecord) -> Result<ContactRef, PluginError> {
    invoke("contacts", "create", contact).await
}

/// Deletes the contact with `id`.
pub async fn delete(id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete", &json!({ "id": id })).await
}

/// Lists contact ids. `limit` of 0, or no limit, returns every match.
pub async fn get_all(query: &ContactQuery) -> Result<Vec<ContactRef>, PluginError> {
    invoke("contacts", "get_all", query).await
}

/// Lists contacts projected to `fields`. An empty field list returns every field.
pub async fn get_all_details(query: &ContactQuery) -> Result<Vec<ContactRecord>, PluginError> {
    invoke("contacts", "get_all_details", query).await
}

/// Counts contacts matching `query`.
pub async fn get_count(query: &ContactQuery) -> Result<u64, PluginError> {
    invoke("contacts", "get_count", query).await
}

/// True when the address book has at least one contact.
pub async fn has_any() -> Result<bool, PluginError> {
    invoke("contacts", "has_any", &json!({})).await
}

/// Reads the requested fields of one contact. An empty field list returns every field.
pub async fn get_details(id: &str, fields: &[String]) -> Result<ContactRecord, PluginError> {
    invoke("contacts", "get_details", &json!({ "id": id, "fields": fields })).await
}

/// Writes the fields that are set and leaves the rest. Lists replace the whole list.
pub async fn patch(id: &str, contact: &ContactRecord) -> Result<(), PluginError> {
    let mut body = serde_json::to_value(contact).unwrap_or(json!({}));
    if let Value::Object(map) = &mut body {
        map.insert("id".into(), json!(id));
    }
    invoke("contacts", "patch", &body).await
}

/// Replaces the contact with `contact`. Fields left unset are cleared.
pub async fn update(id: &str, contact: &ContactRecord) -> Result<(), PluginError> {
    let mut body = serde_json::to_value(contact).unwrap_or(json!({}));
    if let Value::Object(map) = &mut body {
        map.insert("id".into(), json!(id));
    }
    invoke("contacts", "update", &body).await
}

/// iOS 18 contact access picker. Returns the contacts the person allowed.
pub async fn present_access_picker() -> Result<Vec<ContactRef>, PluginError> {
    invoke("contacts", "present_access_picker", &json!({})).await
}

/// Opens the system create-contact form. Resolves true when a contact was saved.
pub async fn present_create_form(contact: &ContactRecord) -> Result<bool, PluginError> {
    invoke("contacts", "present_create_form", &json!({ "contact": contact })).await
}

/// Opens the system contact picker. Resolves null when the person dismisses it.
pub async fn present_picker() -> Result<Option<ContactRef>, PluginError> {
    invoke("contacts", "present_picker", &json!({})).await
}

/// Opens the system editor for `id`. Resolves true when the person saves.
pub async fn edit_with_form(id: &str) -> Result<bool, PluginError> {
    invoke("contacts", "edit_with_form", &json!({ "id": id })).await
}

/// Given name of `id`.
pub async fn get_given_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_given_name", id).await
}
/// Sets the given name of `id`.
pub async fn set_given_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_given_name", id, json!(value)).await
}
/// Family name of `id`.
pub async fn get_family_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_family_name", id).await
}
/// Sets the family name of `id`.
pub async fn set_family_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_family_name", id, json!(value)).await
}
/// Middle name of `id`.
pub async fn get_middle_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_middle_name", id).await
}
/// Sets the middle name of `id`.
pub async fn set_middle_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_middle_name", id, json!(value)).await
}
/// Display name of `id`.
pub async fn get_full_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_full_name", id).await
}
/// Nickname of `id`.
pub async fn get_nickname(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_nickname", id).await
}
/// Sets the nickname of `id`.
pub async fn set_nickname(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_nickname", id, json!(value)).await
}
/// Prefix of `id`.
pub async fn get_prefix(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_prefix", id).await
}
/// Sets the prefix of `id`.
pub async fn set_prefix(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_prefix", id, json!(value)).await
}
/// Suffix of `id`.
pub async fn get_suffix(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_suffix", id).await
}
/// Sets the suffix of `id`.
pub async fn set_suffix(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_suffix", id, json!(value)).await
}
/// Phonetic given name of `id`.
pub async fn get_phonetic_given_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_phonetic_given_name", id).await
}
/// Sets the phonetic given name of `id`.
pub async fn set_phonetic_given_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_phonetic_given_name", id, json!(value)).await
}
/// Phonetic family name of `id`.
pub async fn get_phonetic_family_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_phonetic_family_name", id).await
}
/// Sets the phonetic family name of `id`.
pub async fn set_phonetic_family_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_phonetic_family_name", id, json!(value)).await
}
/// Phonetic middle name of `id`.
pub async fn get_phonetic_middle_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_phonetic_middle_name", id).await
}
/// Sets the phonetic middle name of `id`.
pub async fn set_phonetic_middle_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_phonetic_middle_name", id, json!(value)).await
}
/// Phonetic company name of `id`.
pub async fn get_phonetic_company_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_phonetic_company_name", id).await
}
/// Sets the phonetic company name of `id`.
pub async fn set_phonetic_company_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_phonetic_company_name", id, json!(value)).await
}
/// Company of `id`.
pub async fn get_company(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_company", id).await
}
/// Sets the company of `id`.
pub async fn set_company(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_company", id, json!(value)).await
}
/// Job title of `id`.
pub async fn get_job_title(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_job_title", id).await
}
/// Sets the job title of `id`.
pub async fn set_job_title(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_job_title", id, json!(value)).await
}
/// Department of `id`.
pub async fn get_department(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_department", id).await
}
/// Sets the department of `id`.
pub async fn set_department(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_department", id, json!(value)).await
}
/// Birthday of `id`.
pub async fn get_birthday(id: &str) -> Result<Option<DateParts>, PluginError> {
    invoke("contacts", "get_birthday", &json!({ "id": id })).await
}
/// Sets the birthday of `id`.
pub async fn set_birthday(id: &str, value: &DateParts) -> Result<(), PluginError> {
    field_set("set_birthday", id, serde_json::to_value(value).unwrap_or(json!(null))).await
}
/// Non-Gregorian birthday of `id`. iOS only.
pub async fn get_non_gregorian_birthday(id: &str) -> Result<Option<DateParts>, PluginError> {
    invoke("contacts", "get_non_gregorian_birthday", &json!({ "id": id })).await
}
/// Sets the non-Gregorian birthday of `id`. iOS only.
pub async fn set_non_gregorian_birthday(id: &str, value: &DateParts) -> Result<(), PluginError> {
    field_set("set_non_gregorian_birthday", id, serde_json::to_value(value).unwrap_or(json!(null))).await
}
/// Maiden name of `id`. iOS only.
pub async fn get_maiden_name(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_maiden_name", id).await
}
/// Sets the maiden name of `id`. iOS only.
pub async fn set_maiden_name(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_maiden_name", id, json!(value)).await
}
/// Note of `id`.
pub async fn get_note(id: &str) -> Result<Option<String>, PluginError> {
    field_get("get_note", id).await
}
/// Sets the note of `id`.
pub async fn set_note(id: &str, value: &str) -> Result<(), PluginError> {
    field_set("set_note", id, json!(value)).await
}
/// Whether `id` is starred.
pub async fn get_is_favourite(id: &str) -> Result<bool, PluginError> {
    invoke("contacts", "get_is_favourite", &json!({ "id": id })).await
}
/// Sets whether `id` is starred.
pub async fn set_is_favourite(id: &str, value: bool) -> Result<(), PluginError> {
    field_set("set_is_favourite", id, json!(value)).await
}
/// Full-size photo of `id`, or null.
pub async fn get_image(id: &str) -> Result<Option<ContactImage>, PluginError> {
    invoke("contacts", "get_image", &json!({ "id": id })).await
}
/// Sets the photo of `id` from a file or content `uri`.
pub async fn set_image(id: &str, uri: &str) -> Result<(), PluginError> {
    field_set("set_image", id, json!(uri)).await
}
/// Thumbnail of `id`, or null.
pub async fn get_thumbnail(id: &str) -> Result<Option<ContactImage>, PluginError> {
    invoke("contacts", "get_thumbnail", &json!({ "id": id })).await
}

/// Phone numbers of `id`.
pub async fn get_phones(id: &str) -> Result<Vec<Phone>, PluginError> {
    invoke("contacts", "get_phones", &json!({ "id": id })).await
}
/// Adds a phone number and returns its id.
pub async fn add_phone(id: &str, phone: &Phone) -> Result<String, PluginError> {
    invoke("contacts", "add_phone", &item_body(id, "phone", phone)).await
}
/// Replaces the phone number `phone.id` on contact `id`.
pub async fn update_phone(id: &str, phone: &Phone) -> Result<(), PluginError> {
    invoke("contacts", "update_phone", &item_body(id, "phone", phone)).await
}
/// Removes phone `item_id` from contact `id`.
pub async fn delete_phone(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_phone", &json!({ "id": id, "item_id": item_id })).await
}
/// Email addresses of `id`.
pub async fn get_emails(id: &str) -> Result<Vec<Email>, PluginError> {
    invoke("contacts", "get_emails", &json!({ "id": id })).await
}
/// Adds an email and returns its id.
pub async fn add_email(id: &str, email: &Email) -> Result<String, PluginError> {
    invoke("contacts", "add_email", &item_body(id, "email", email)).await
}
/// Replaces the email `email.id` on contact `id`.
pub async fn update_email(id: &str, email: &Email) -> Result<(), PluginError> {
    invoke("contacts", "update_email", &item_body(id, "email", email)).await
}
/// Removes email `item_id` from contact `id`.
pub async fn delete_email(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_email", &json!({ "id": id, "item_id": item_id })).await
}
/// Postal addresses of `id`.
pub async fn get_addresses(id: &str) -> Result<Vec<Address>, PluginError> {
    invoke("contacts", "get_addresses", &json!({ "id": id })).await
}
/// Adds an address and returns its id.
pub async fn add_address(id: &str, address: &Address) -> Result<String, PluginError> {
    invoke("contacts", "add_address", &item_body(id, "address", address)).await
}
/// Replaces the address `address.id` on contact `id`.
pub async fn update_address(id: &str, address: &Address) -> Result<(), PluginError> {
    invoke("contacts", "update_address", &item_body(id, "address", address)).await
}
/// Removes address `item_id` from contact `id`.
pub async fn delete_address(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_address", &json!({ "id": id, "item_id": item_id })).await
}
/// Dates of `id`, other than the birthday.
pub async fn get_dates(id: &str) -> Result<Vec<DateParts>, PluginError> {
    invoke("contacts", "get_dates", &json!({ "id": id })).await
}
/// Adds a date and returns its id.
pub async fn add_date(id: &str, date: &DateParts) -> Result<String, PluginError> {
    invoke("contacts", "add_date", &item_body(id, "date", date)).await
}
/// Replaces the date `date.id` on contact `id`.
pub async fn update_date(id: &str, date: &DateParts) -> Result<(), PluginError> {
    invoke("contacts", "update_date", &item_body(id, "date", date)).await
}
/// Removes date `item_id` from contact `id`.
pub async fn delete_date(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_date", &json!({ "id": id, "item_id": item_id })).await
}
/// Extra names of `id`. iOS only.
pub async fn get_extra_names(id: &str) -> Result<Vec<ExtraName>, PluginError> {
    invoke("contacts", "get_extra_names", &json!({ "id": id })).await
}
/// Adds an extra name and returns its id. iOS only.
pub async fn add_extra_name(id: &str, extra: &ExtraName) -> Result<String, PluginError> {
    invoke("contacts", "add_extra_name", &item_body(id, "extra_name", extra)).await
}
/// Replaces extra name `extra.id` on contact `id`. iOS only.
pub async fn update_extra_name(id: &str, extra: &ExtraName) -> Result<(), PluginError> {
    invoke("contacts", "update_extra_name", &item_body(id, "extra_name", extra)).await
}
/// Removes extra name `item_id` from contact `id`. iOS only.
pub async fn delete_extra_name(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_extra_name", &json!({ "id": id, "item_id": item_id })).await
}
/// Instant-message addresses of `id`.
pub async fn get_im_addresses(id: &str) -> Result<Vec<ImAddress>, PluginError> {
    invoke("contacts", "get_im_addresses", &json!({ "id": id })).await
}
/// Adds an instant-message address and returns its id.
pub async fn add_im_address(id: &str, im: &ImAddress) -> Result<String, PluginError> {
    invoke("contacts", "add_im_address", &item_body(id, "im_address", im)).await
}
/// Replaces instant-message address `im.id` on contact `id`.
pub async fn update_im_address(id: &str, im: &ImAddress) -> Result<(), PluginError> {
    invoke("contacts", "update_im_address", &item_body(id, "im_address", im)).await
}
/// Removes instant-message address `item_id` from contact `id`.
pub async fn delete_im_address(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_im_address", &json!({ "id": id, "item_id": item_id })).await
}
/// Relations of `id`.
pub async fn get_relations(id: &str) -> Result<Vec<Relation>, PluginError> {
    invoke("contacts", "get_relations", &json!({ "id": id })).await
}
/// Adds a relation and returns its id.
pub async fn add_relation(id: &str, relation: &Relation) -> Result<String, PluginError> {
    invoke("contacts", "add_relation", &item_body(id, "relation", relation)).await
}
/// Replaces relation `relation.id` on contact `id`.
pub async fn update_relation(id: &str, relation: &Relation) -> Result<(), PluginError> {
    invoke("contacts", "update_relation", &item_body(id, "relation", relation)).await
}
/// Removes relation `item_id` from contact `id`.
pub async fn delete_relation(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_relation", &json!({ "id": id, "item_id": item_id })).await
}
/// Social profiles of `id`. iOS only.
pub async fn get_social_profiles(id: &str) -> Result<Vec<SocialProfile>, PluginError> {
    invoke("contacts", "get_social_profiles", &json!({ "id": id })).await
}
/// Adds a social profile and returns its id. iOS only.
pub async fn add_social_profile(id: &str, profile: &SocialProfile) -> Result<String, PluginError> {
    invoke("contacts", "add_social_profile", &item_body(id, "social_profile", profile)).await
}
/// Replaces social profile `profile.id` on contact `id`. iOS only.
pub async fn update_social_profile(id: &str, profile: &SocialProfile) -> Result<(), PluginError> {
    invoke("contacts", "update_social_profile", &item_body(id, "social_profile", profile)).await
}
/// Removes social profile `item_id` from contact `id`. iOS only.
pub async fn delete_social_profile(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_social_profile", &json!({ "id": id, "item_id": item_id })).await
}
/// URLs of `id`.
pub async fn get_url_addresses(id: &str) -> Result<Vec<UrlAddress>, PluginError> {
    invoke("contacts", "get_url_addresses", &json!({ "id": id })).await
}
/// Adds a URL and returns its id.
pub async fn add_url_address(id: &str, url: &UrlAddress) -> Result<String, PluginError> {
    invoke("contacts", "add_url_address", &item_body(id, "url_address", url)).await
}
/// Replaces URL `url.id` on contact `id`.
pub async fn update_url_address(id: &str, url: &UrlAddress) -> Result<(), PluginError> {
    invoke("contacts", "update_url_address", &item_body(id, "url_address", url)).await
}
/// Removes URL `item_id` from contact `id`.
pub async fn delete_url_address(id: &str, item_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_url_address", &json!({ "id": id, "item_id": item_id })).await
}

/// Lists contact containers. iOS only.
pub async fn get_containers() -> Result<Vec<ContainerRef>, PluginError> {
    invoke("contacts", "get_containers", &json!({})).await
}
/// The default container. iOS only.
pub async fn get_default_container() -> Result<ContainerRef, PluginError> {
    invoke("contacts", "get_default_container", &json!({})).await
}
/// Name of container `id`. iOS only.
pub async fn get_container_name(id: &str) -> Result<String, PluginError> {
    invoke("contacts", "get_container_name", &json!({ "id": id })).await
}
/// Type of container `id`: `local`, `exchange`, `cardDAV`, or `unassigned`. iOS only.
pub async fn get_container_type(id: &str) -> Result<String, PluginError> {
    invoke("contacts", "get_container_type", &json!({ "id": id })).await
}
/// Contacts in container `id`. iOS only.
pub async fn get_container_contacts(id: &str) -> Result<Vec<ContactRef>, PluginError> {
    invoke("contacts", "get_container_contacts", &json!({ "id": id })).await
}
/// Groups in container `id`. iOS only.
pub async fn get_container_groups(id: &str) -> Result<Vec<GroupRef>, PluginError> {
    invoke("contacts", "get_container_groups", &json!({ "id": id })).await
}
/// Creates a group named `name` in `container_id` when that id is set. iOS only.
pub async fn create_group(name: &str, container_id: Option<&str>) -> Result<GroupRef, PluginError> {
    invoke("contacts", "create_group", &json!({ "name": name, "container_id": container_id })).await
}
/// Deletes group `id`. iOS only.
pub async fn delete_group(id: &str) -> Result<(), PluginError> {
    invoke("contacts", "delete_group", &json!({ "id": id })).await
}
/// Lists groups. Pass a container id to limit the list. iOS only.
pub async fn get_groups(container_id: Option<&str>) -> Result<Vec<GroupRef>, PluginError> {
    invoke("contacts", "get_groups", &json!({ "container_id": container_id })).await
}
/// Name of group `id`. iOS only.
pub async fn get_group_name(id: &str) -> Result<String, PluginError> {
    invoke("contacts", "get_group_name", &json!({ "id": id })).await
}
/// Renames group `id`. iOS only.
pub async fn set_group_name(id: &str, name: &str) -> Result<(), PluginError> {
    invoke("contacts", "set_group_name", &json!({ "id": id, "name": name })).await
}
/// Contacts in group `id`. iOS only.
pub async fn get_group_contacts(id: &str) -> Result<Vec<ContactRef>, PluginError> {
    invoke("contacts", "get_group_contacts", &json!({ "id": id })).await
}
/// Adds contact `contact_id` to group `id`. iOS only.
pub async fn add_contact_to_group(id: &str, contact_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "add_contact_to_group", &json!({ "id": id, "contact_id": contact_id })).await
}
/// Removes contact `contact_id` from group `id`. iOS only.
pub async fn remove_contact_from_group(id: &str, contact_id: &str) -> Result<(), PluginError> {
    invoke("contacts", "remove_contact_from_group", &json!({ "id": id, "contact_id": contact_id })).await
}

async fn field_get(method: &str, id: &str) -> Result<Option<String>, PluginError> {
    invoke("contacts", method, &json!({ "id": id })).await
}

async fn field_set(method: &str, id: &str, value: Value) -> Result<(), PluginError> {
    invoke("contacts", method, &json!({ "id": id, "value": value })).await
}

fn item_body<T: Serialize>(id: &str, key: &str, item: &T) -> Value {
    json!({ "id": id, key: item })
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};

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

    #[tokio::test]
    async fn create_sends_the_contact_fields() {
        let _guard = Guard::install();
        install_mock_plugin("contacts", |method, payload| {
            assert_eq!(method, "create");
            let body: Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["given_name"], "Ada");
            assert_eq!(body["family_name"], "Lovelace");
            assert_eq!(body["phones"][0]["number"], "+15551212");
            assert_eq!(body["phones"][0]["label"], "mobile");
            Ok(json!({ "id": "contact-1" }))
        });
        let mut contact = ContactRecord::default();
        contact.given_name = Some("Ada".into());
        contact.family_name = Some("Lovelace".into());
        contact.phones = Some(vec![Phone {
            label: Some("mobile".into()),
            number: Some("+15551212".into()),
            ..Phone::default()
        }]);
        let created = create(&contact).await.unwrap();
        assert_eq!(created.id, "contact-1");
    }

    #[tokio::test]
    async fn get_permissions_reads_the_success_value() {
        let _guard = Guard::install();
        install_mock_plugin("contacts", |method, payload| {
            assert_eq!(method, "get_permissions");
            assert_eq!(payload, "{}");
            Ok(json!({
                "can_ask_again": true,
                "expires": "never",
                "granted": true,
                "status": "granted",
                "access_privileges": "all"
            }))
        });
        let permission = get_permissions().await.unwrap();
        assert!(permission.granted);
        assert_eq!(permission.status, "granted");
        assert_eq!(permission.access_privileges.as_deref(), Some("all"));
        assert_eq!(permission.expires, PermissionExpiration::Never("never".into()));
    }

    #[tokio::test]
    async fn host_error_stays_plugin_error() {
        let _guard = Guard::install();
        install_mock_plugin("contacts", |_method, _payload| {
            Err(("permission_denied".into(), "Contacts permission is required".into()))
        });
        let error = get_all(&ContactQuery::default()).await.unwrap_err();
        assert_eq!(error.sdk, "contacts");
        assert_eq!(error.code, "permission_denied");
    }

    #[tokio::test]
    async fn missing_host_is_not_installed() {
        let _guard = Guard::install();
        let error = has_any().await.unwrap_err();
        assert_eq!(error.sdk, "contacts");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_invalid_response() {
        let _guard = Guard::install();
        install_mock_plugin("contacts", |_method, _payload| Ok(json!("nope")));
        let error = get_count(&ContactQuery::default()).await.unwrap_err();
        assert_eq!(error.sdk, "contacts");
        assert_eq!(error.code, "invalid_response");
    }
}
