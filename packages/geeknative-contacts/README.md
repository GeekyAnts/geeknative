Device contacts for geeknative apps: app Rust calls `geeknative_contacts::create`, `geeknative_contacts::get_all`, `geeknative_contacts::get_phones`, and the other methods in `geeknative.module.json`, and the iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`. This mirrors expo-contacts. Field names are snake_case. `sort_order` is `givenName`, `familyName`, `none`, or `userDefault`. `get_permissions` and `request_permissions` return `status` (`granted`, `denied`, or `undetermined`), `granted`, `can_ask_again`, `expires`, and `access_privileges` (`all`, `limited`, or `none`). A missing contact id is `invalid_payload`. A missing contact is `not_found`. Reading or writing without access is `permission_denied`. Groups, containers, social profiles, the access picker, and the contact access button run on iOS. Android returns `unavailable` for those. The web host has no address book and returns `unavailable`. A form with nowhere to present returns `not_allowed`. Android needs `READ_CONTACTS` and `WRITE_CONTACTS`. iOS needs `NSContactsUsageDescription`. Install with `npx geeknative add-package geeknative-contacts`.


| Function | What it does |
|---|---|
| `get_permissions() -> Result<PermissionResponse, PluginError>` | Reads and writes the device address book. This mirrors expo-contacts. |
| `request_permissions() -> Result<PermissionResponse, PluginError>` | Asks for contacts access and returns the same shape as `get_permissions`. |
| `is_available() -> Result<bool, PluginError>` | Whether the iOS contact access button can be shown. |
| `create(contact) -> Result<ContactRef, PluginError>` | Creates a contact and returns its id. |
| `delete(id) -> Result<(), PluginError>` | Deletes the contact with `id`. |
| `get_all(query) -> Result<Vec<ContactRef>, PluginError>` | Lists contact ids. `limit` of 0, or no limit, returns every match. |
| `get_all_details(query) -> Result<Vec<ContactRecord>, PluginError>` | Lists contacts projected to `fields`. An empty field list returns every field. |
| `get_count(query) -> Result<u64, PluginError>` | Counts contacts matching `query`. |
| `has_any() -> Result<bool, PluginError>` | True when the address book has at least one contact. |
| `get_details(id, fields) -> Result<ContactRecord, PluginError>` | Reads the requested fields of one contact. An empty field list returns every field. |
| `patch(id, contact) -> Result<(), PluginError>` | Writes the fields that are set and leaves the rest. Lists replace the whole list. |
| `update(id, contact) -> Result<(), PluginError>` | Replaces the contact with `contact`. Fields left unset are cleared. |
| `present_access_picker() -> Result<Vec<ContactRef>, PluginError>` | iOS 18 contact access picker. Returns the contacts the person allowed. |
| `present_create_form(contact) -> Result<bool, PluginError>` | Opens the system create-contact form. Resolves true when a contact was saved. |
| `present_picker() -> Result<Option<ContactRef>, PluginError>` | Opens the system contact picker. Resolves null when the person dismisses it. |
| `edit_with_form(id) -> Result<bool, PluginError>` | Opens the system editor for `id`. Resolves true when the person saves. |
| `get_given_name(id) -> Result<Option<String>, PluginError>` | Given name of `id`. |
| `set_given_name(id, value) -> Result<(), PluginError>` | Sets the given name of `id`. |
| `get_family_name(id) -> Result<Option<String>, PluginError>` | Family name of `id`. |
| `set_family_name(id, value) -> Result<(), PluginError>` | Sets the family name of `id`. |
| `get_middle_name(id) -> Result<Option<String>, PluginError>` | Middle name of `id`. |
| `set_middle_name(id, value) -> Result<(), PluginError>` | Sets the middle name of `id`. |
| `get_full_name(id) -> Result<Option<String>, PluginError>` | Display name of `id`. |
| `get_nickname(id) -> Result<Option<String>, PluginError>` | Nickname of `id`. |
| `set_nickname(id, value) -> Result<(), PluginError>` | Sets the nickname of `id`. |
| `get_prefix(id) -> Result<Option<String>, PluginError>` | Prefix of `id`. |
| `set_prefix(id, value) -> Result<(), PluginError>` | Sets the prefix of `id`. |
| `get_suffix(id) -> Result<Option<String>, PluginError>` | Suffix of `id`. |
| `set_suffix(id, value) -> Result<(), PluginError>` | Sets the suffix of `id`. |
| `get_phonetic_given_name(id) -> Result<Option<String>, PluginError>` | Phonetic given name of `id`. |
| `set_phonetic_given_name(id, value) -> Result<(), PluginError>` | Sets the phonetic given name of `id`. |
| `get_phonetic_family_name(id) -> Result<Option<String>, PluginError>` | Phonetic family name of `id`. |
| `set_phonetic_family_name(id, value) -> Result<(), PluginError>` | Sets the phonetic family name of `id`. |
| `get_phonetic_middle_name(id) -> Result<Option<String>, PluginError>` | Phonetic middle name of `id`. |
| `set_phonetic_middle_name(id, value) -> Result<(), PluginError>` | Sets the phonetic middle name of `id`. |
| `get_phonetic_company_name(id) -> Result<Option<String>, PluginError>` | Phonetic company name of `id`. |
| `set_phonetic_company_name(id, value) -> Result<(), PluginError>` | Sets the phonetic company name of `id`. |
| `get_company(id) -> Result<Option<String>, PluginError>` | Company of `id`. |
| `set_company(id, value) -> Result<(), PluginError>` | Sets the company of `id`. |
| `get_job_title(id) -> Result<Option<String>, PluginError>` | Job title of `id`. |
| `set_job_title(id, value) -> Result<(), PluginError>` | Sets the job title of `id`. |
| `get_department(id) -> Result<Option<String>, PluginError>` | Department of `id`. |
| `set_department(id, value) -> Result<(), PluginError>` | Sets the department of `id`. |
| `get_birthday(id) -> Result<Option<DateParts>, PluginError>` | Birthday of `id`. |
| `set_birthday(id, value) -> Result<(), PluginError>` | Sets the birthday of `id`. |
| `get_non_gregorian_birthday(id) -> Result<Option<DateParts>, PluginError>` | Non-Gregorian birthday of `id`. iOS only. |
| `set_non_gregorian_birthday(id, value) -> Result<(), PluginError>` | Sets the non-Gregorian birthday of `id`. iOS only. |
| `get_maiden_name(id) -> Result<Option<String>, PluginError>` | Maiden name of `id`. iOS only. |
| `set_maiden_name(id, value) -> Result<(), PluginError>` | Sets the maiden name of `id`. iOS only. |
| `get_note(id) -> Result<Option<String>, PluginError>` | Note of `id`. |
| `set_note(id, value) -> Result<(), PluginError>` | Sets the note of `id`. |
| `get_is_favourite(id) -> Result<bool, PluginError>` | Whether `id` is starred. |
| `set_is_favourite(id, value) -> Result<(), PluginError>` | Sets whether `id` is starred. |
| `get_image(id) -> Result<Option<ContactImage>, PluginError>` | Full-size photo of `id`, or null. |
| `set_image(id, uri) -> Result<(), PluginError>` | Sets the photo of `id` from a file or content `uri`. |
| `get_thumbnail(id) -> Result<Option<ContactImage>, PluginError>` | Thumbnail of `id`, or null. |
| `get_phones(id) -> Result<Vec<Phone>, PluginError>` | Phone numbers of `id`. |
| `add_phone(id, phone) -> Result<String, PluginError>` | Adds a phone number and returns its id. |
| `update_phone(id, phone) -> Result<(), PluginError>` | Replaces the phone number `phone.id` on contact `id`. |
| `delete_phone(id, item_id) -> Result<(), PluginError>` | Removes phone `item_id` from contact `id`. |
| `get_emails(id) -> Result<Vec<Email>, PluginError>` | Email addresses of `id`. |
| `add_email(id, email) -> Result<String, PluginError>` | Adds an email and returns its id. |
| `update_email(id, email) -> Result<(), PluginError>` | Replaces the email `email.id` on contact `id`. |
| `delete_email(id, item_id) -> Result<(), PluginError>` | Removes email `item_id` from contact `id`. |
| `get_addresses(id) -> Result<Vec<Address>, PluginError>` | Postal addresses of `id`. |
| `add_address(id, address) -> Result<String, PluginError>` | Adds an address and returns its id. |
| `update_address(id, address) -> Result<(), PluginError>` | Replaces the address `address.id` on contact `id`. |
| `delete_address(id, item_id) -> Result<(), PluginError>` | Removes address `item_id` from contact `id`. |
| `get_dates(id) -> Result<Vec<DateParts>, PluginError>` | Dates of `id`, other than the birthday. |
| `add_date(id, date) -> Result<String, PluginError>` | Adds a date and returns its id. |
| `update_date(id, date) -> Result<(), PluginError>` | Replaces the date `date.id` on contact `id`. |
| `delete_date(id, item_id) -> Result<(), PluginError>` | Removes date `item_id` from contact `id`. |
| `get_extra_names(id) -> Result<Vec<ExtraName>, PluginError>` | Extra names of `id`. iOS only. |
| `add_extra_name(id, extra) -> Result<String, PluginError>` | Adds an extra name and returns its id. iOS only. |
| `update_extra_name(id, extra) -> Result<(), PluginError>` | Replaces extra name `extra.id` on contact `id`. iOS only. |
| `delete_extra_name(id, item_id) -> Result<(), PluginError>` | Removes extra name `item_id` from contact `id`. iOS only. |
| `get_im_addresses(id) -> Result<Vec<ImAddress>, PluginError>` | Instant-message addresses of `id`. |
| `add_im_address(id, im) -> Result<String, PluginError>` | Adds an instant-message address and returns its id. |
| `update_im_address(id, im) -> Result<(), PluginError>` | Replaces instant-message address `im.id` on contact `id`. |
| `delete_im_address(id, item_id) -> Result<(), PluginError>` | Removes instant-message address `item_id` from contact `id`. |
| `get_relations(id) -> Result<Vec<Relation>, PluginError>` | Relations of `id`. |
| `add_relation(id, relation) -> Result<String, PluginError>` | Adds a relation and returns its id. |
| `update_relation(id, relation) -> Result<(), PluginError>` | Replaces relation `relation.id` on contact `id`. |
| `delete_relation(id, item_id) -> Result<(), PluginError>` | Removes relation `item_id` from contact `id`. |
| `get_social_profiles(id) -> Result<Vec<SocialProfile>, PluginError>` | Social profiles of `id`. iOS only. |
| `add_social_profile(id, profile) -> Result<String, PluginError>` | Adds a social profile and returns its id. iOS only. |
| `update_social_profile(id, profile) -> Result<(), PluginError>` | Replaces social profile `profile.id` on contact `id`. iOS only. |
| `delete_social_profile(id, item_id) -> Result<(), PluginError>` | Removes social profile `item_id` from contact `id`. iOS only. |
| `get_url_addresses(id) -> Result<Vec<UrlAddress>, PluginError>` | URLs of `id`. |
| `add_url_address(id, url) -> Result<String, PluginError>` | Adds a URL and returns its id. |
| `update_url_address(id, url) -> Result<(), PluginError>` | Replaces URL `url.id` on contact `id`. |
| `delete_url_address(id, item_id) -> Result<(), PluginError>` | Removes URL `item_id` from contact `id`. |
| `get_containers() -> Result<Vec<ContainerRef>, PluginError>` | Lists contact containers. iOS only. |
| `get_default_container() -> Result<ContainerRef, PluginError>` | The default container. iOS only. |
| `get_container_name(id) -> Result<String, PluginError>` | Name of container `id`. iOS only. |
| `get_container_type(id) -> Result<String, PluginError>` | Type of container `id`: `local`, `exchange`, `cardDAV`, or `unassigned`. iOS only. |
| `get_container_contacts(id) -> Result<Vec<ContactRef>, PluginError>` | Contacts in container `id`. iOS only. |
| `get_container_groups(id) -> Result<Vec<GroupRef>, PluginError>` | Groups in container `id`. iOS only. |
| `create_group(name, container_id) -> Result<GroupRef, PluginError>` | Creates a group named `name` in `container_id` when that id is set. iOS only. |
| `delete_group(id) -> Result<(), PluginError>` | Deletes group `id`. iOS only. |
| `get_groups(container_id) -> Result<Vec<GroupRef>, PluginError>` | Lists groups. Pass a container id to limit the list. iOS only. |
| `get_group_name(id) -> Result<String, PluginError>` | Name of group `id`. iOS only. |
| `set_group_name(id, name) -> Result<(), PluginError>` | Renames group `id`. iOS only. |
| `get_group_contacts(id) -> Result<Vec<ContactRef>, PluginError>` | Contacts in group `id`. iOS only. |
| `add_contact_to_group(id, contact_id) -> Result<(), PluginError>` | Adds contact `contact_id` to group `id`. iOS only. |
| `remove_contact_from_group(id, contact_id) -> Result<(), PluginError>` | Removes contact `contact_id` from group `id`. iOS only. |
