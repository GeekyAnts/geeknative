package dev.geeknative.contacts

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.ContactsContract
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Event
import android.provider.ContactsContract.CommonDataKinds.Nickname
import android.provider.ContactsContract.CommonDataKinds.Note
import android.provider.ContactsContract.CommonDataKinds.Organization
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.StructuredName
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal
import android.provider.ContactsContract.Contacts
import android.provider.ContactsContract.Data
import android.provider.ContactsContract.RawContacts
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

object ContactsPlugin {
    private val permissionGate = Mutex()
    private var waiter: CompletableDeferred<Boolean>? = null

    @JvmStatic
    fun completePermission(granted: Boolean) {
        waiter?.complete(granted)
        waiter = null
    }

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "get_permissions" -> ok(permissionJson(context))
            "request_permissions" -> requestPermissions(context)
            "is_available", "present_access_picker" ->
                err("unavailable", "The contact access button is not available")
            "get_containers", "get_default_container", "get_container_name", "get_container_type",
            "get_container_contacts", "get_container_groups" ->
                err("unavailable", "Containers are not available")
            "create_group", "delete_group", "get_groups", "get_group_name", "set_group_name",
            "get_group_contacts", "add_contact_to_group", "remove_contact_from_group" ->
                err("unavailable", "Groups are not available")
            "get_social_profiles", "add_social_profile", "update_social_profile", "delete_social_profile" ->
                err("unavailable", "Social profiles are not available")
            "get_extra_names", "add_extra_name", "update_extra_name", "delete_extra_name" ->
                err("unavailable", "Extra names are not available")
            "get_non_gregorian_birthday", "set_non_gregorian_birthday" ->
                err("unavailable", "Non-Gregorian birthdays are not available")
            "get_maiden_name", "set_maiden_name" ->
                err("unavailable", "Maiden name is not available")
            "present_create_form", "present_picker", "edit_with_form" ->
                presentForm(payloadJson, method)
            "create" -> create(context, payloadJson)
            "delete" -> delete(context, payloadJson)
            "get_all" -> list(context, payloadJson, details = false)
            "get_all_details" -> list(context, payloadJson, details = true)
            "get_count" -> count(context, payloadJson)
            "has_any" -> hasAny(context)
            "get_details" -> details(context, payloadJson)
            "patch" -> write(context, payloadJson, replace = false)
            "update" -> write(context, payloadJson, replace = true)
            else -> field(context, method, payloadJson)
        }
    }

    private suspend fun requestPermissions(context: Context): String {
        if (hasContacts(context)) return ok(permissionJson(context))
        permissionGate.withLock {
            val deferred = CompletableDeferred<Boolean>()
            waiter = deferred
            context.startActivity(
                Intent(context, ContactsPermissionActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            deferred.await()
        }
        return ok(permissionJson(context))
    }
}

class ContactsPermissionActivity : Activity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        requestPermissions(
            arrayOf(Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS),
            47,
        )
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val granted = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }
        ContactsPlugin.completePermission(granted)
        finish()
    }
}

private fun presentForm(payloadJson: String, method: String): String {
    val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
    if (method == "edit_with_form" && body.optString("id").isEmpty()) {
        return err("invalid_payload", "Contact id is required")
    }
    return err("not_allowed", "No activity to present the contact form")
}

private fun create(context: Context, payloadJson: String): String {
    val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
    if (!hasContacts(context)) return permissionDenied()
    return try {
        val rawValues = ContentValues()
        rawValues.put(RawContacts.ACCOUNT_TYPE, null as String?)
        rawValues.put(RawContacts.ACCOUNT_NAME, null as String?)
        val rawUri = context.contentResolver.insert(RawContacts.CONTENT_URI, rawValues)
            ?: return err("not_allowed", "Contact could not be created")
        val rawId = rawUri.lastPathSegment ?: return err("not_allowed", "Contact could not be created")
        insertName(context, rawId, body)
        insertOrg(context, rawId, body)
        insertText(context, rawId, Nickname.CONTENT_ITEM_TYPE, Nickname.NAME, body.optString("nickname", ""))
        insertText(context, rawId, Note.CONTENT_ITEM_TYPE, Note.NOTE, body.optString("note", ""))
        body.optJSONObject("birthday")?.let { insertBirthday(context, rawId, it) }
        val phones = body.optJSONArray("phones")
        if (phones != null) {
            for (i in 0 until phones.length()) insertData(context, rawId, phoneValues(phones.getJSONObject(i)))
        }
        val emails = body.optJSONArray("emails")
        if (emails != null) {
            for (i in 0 until emails.length()) insertData(context, rawId, emailValues(emails.getJSONObject(i)))
        }
        val aggregated = contactIdForRaw(context, rawId)
        val contactId = if (aggregated.isNullOrEmpty() || aggregated == "0") rawId else aggregated
        ok(JSONObject().put("id", contactId))
    } catch (error: SecurityException) {
        permissionDenied()
    } catch (error: Exception) {
        err("not_allowed", error.message ?: "Contact could not be created")
    }
}

private fun delete(context: Context, payloadJson: String): String {
    val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
    val id = body.optString("id")
    if (id.isEmpty()) return err("invalid_payload", "Contact id is required")
    if (!hasContacts(context)) return permissionDenied()
    val uri = ContentUris.withAppendedId(Contacts.CONTENT_URI, id.toLongOrNull() ?: return err("not_found", "Contact with id $id could not be found"))
    val removed = try {
        context.contentResolver.delete(uri, null, null)
    } catch (error: SecurityException) {
        return permissionDenied()
    } catch (error: Exception) {
        return err("not_allowed", error.message ?: "Contact could not be deleted")
    }
    if (removed == 0) return err("not_found", "Contact with id $id could not be found")
    return ok(JSONObject.NULL)
}

private fun list(context: Context, payloadJson: String, details: Boolean): String {
    val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
    if (!hasContacts(context)) return permissionDenied()
    val name = body.optString("name", "")
    val selection = if (name.isEmpty()) null else "${Contacts.DISPLAY_NAME} LIKE ?"
    val args = if (name.isEmpty()) null else arrayOf("%$name%")
    val sort = when (body.optString("sort_order")) {
        "none" -> null
        else -> "${Contacts.DISPLAY_NAME} ASC"
    }
    val rows = JSONArray()
    try {
        context.contentResolver.query(Contacts.CONTENT_URI, arrayOf(Contacts._ID, Contacts.DISPLAY_NAME, Contacts.STARRED), selection, args, sort)?.use { cursor ->
            val idCol = cursor.getColumnIndex(Contacts._ID)
            while (cursor.moveToNext()) {
                val id = cursor.getString(idCol)
                if (details) rows.put(contactJson(context, id, body.optJSONArray("fields")))
                else rows.put(JSONObject().put("id", id))
            }
        }
    } catch (error: SecurityException) {
        return permissionDenied()
    } catch (error: Exception) {
        return err("unavailable", error.message ?: "Contacts are not available")
    }
    return ok(page(rows, body))
}

private fun count(context: Context, payloadJson: String): String {
    val listed = list(context, payloadJson, details = false)
    val body = JSONObject(listed)
    if (!body.optBoolean("ok")) return listed
    return ok(body.getJSONArray("data").length())
}

private fun hasAny(context: Context): String {
    if (!hasContacts(context)) return permissionDenied()
    val listed = list(context, "{}", details = false)
    val body = JSONObject(listed)
    if (!body.optBoolean("ok")) return listed
    return ok(body.getJSONArray("data").length() > 0)
}

private fun details(context: Context, payloadJson: String): String {
    val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
    val id = body.optString("id")
    if (id.isEmpty()) return err("invalid_payload", "Contact id is required")
    if (!hasContacts(context)) return permissionDenied()
    if (!exists(context, id)) return err("not_found", "Contact with id $id could not be found")
    return ok(contactJson(context, id, body.optJSONArray("fields")))
}

private fun write(context: Context, payloadJson: String, replace: Boolean): String {
    val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
    val id = body.optString("id")
    if (id.isEmpty()) return err("invalid_payload", "Contact id is required")
    if (!hasContacts(context)) return permissionDenied()
    val raw = rawId(context, id) ?: return err("not_found", "Contact with id $id could not be found")
    if (replace) {
        context.contentResolver.delete(Data.CONTENT_URI, "${Data.RAW_CONTACT_ID}=?", arrayOf(raw))
    }
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.GIVEN_NAME, body, "given_name", replace)
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.FAMILY_NAME, body, "family_name", replace)
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.MIDDLE_NAME, body, "middle_name", replace)
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.PREFIX, body, "prefix", replace)
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.SUFFIX, body, "suffix", replace)
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.PHONETIC_GIVEN_NAME, body, "phonetic_given_name", replace)
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.PHONETIC_FAMILY_NAME, body, "phonetic_family_name", replace)
    putText(context, raw, StructuredName.CONTENT_ITEM_TYPE, StructuredName.PHONETIC_MIDDLE_NAME, body, "phonetic_middle_name", replace)
    putText(context, raw, Organization.CONTENT_ITEM_TYPE, Organization.COMPANY, body, "company", replace)
    putText(context, raw, Organization.CONTENT_ITEM_TYPE, Organization.PHONETIC_NAME, body, "phonetic_company_name", replace)
    putText(context, raw, Organization.CONTENT_ITEM_TYPE, Organization.TITLE, body, "job_title", replace)
    putText(context, raw, Organization.CONTENT_ITEM_TYPE, Organization.DEPARTMENT, body, "department", replace)
    putText(context, raw, Nickname.CONTENT_ITEM_TYPE, Nickname.NAME, body, "nickname", replace)
    putText(context, raw, Note.CONTENT_ITEM_TYPE, Note.NOTE, body, "note", replace)
    if (body.has("is_favourite")) {
        val values = ContentValues()
        values.put(Contacts.STARRED, if (body.optBoolean("is_favourite")) 1 else 0)
        context.contentResolver.update(Contacts.CONTENT_URI, values, "${Contacts._ID}=?", arrayOf(id))
    }
    if (body.has("phones") || replace) replaceList(context, raw, Phone.CONTENT_ITEM_TYPE, body.optJSONArray("phones"), ::phoneValues)
    if (body.has("emails") || replace) replaceList(context, raw, Email.CONTENT_ITEM_TYPE, body.optJSONArray("emails"), ::emailValues)
    return ok(JSONObject.NULL)
}

private fun field(context: Context, method: String, payloadJson: String): String {
    val known = method.startsWith("get_") || method.startsWith("set_") || method.startsWith("add_") || method.startsWith("update_") || method.startsWith("delete_")
    if (!known) return err("method_not_found", "Unknown contacts method '$method'")
    val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
    val id = body.optString("id")
    if (id.isEmpty()) return err("invalid_payload", "Contact id is required")
    if (!hasContacts(context)) return permissionDenied()
    if (!exists(context, id)) return err("not_found", "Contact with id $id could not be found")
    val raw = rawId(context, id) ?: return err("not_found", "Contact with id $id could not be found")
    if (method == "get_phones") return ok(queryKind(context, id, Phone.CONTENT_URI, ::phoneJson))
    if (method == "get_emails") return ok(queryKind(context, id, Email.CONTENT_URI, ::emailJson))
    if (method == "get_addresses") return ok(queryKind(context, id, StructuredPostal.CONTENT_URI, ::addressJson))
    if (method == "get_full_name") return ok(displayName(context, id) ?: JSONObject.NULL)
    if (method == "get_is_favourite") return ok(starred(context, id))
    if (method == "get_image" || method == "get_thumbnail") {
        val column = if (method == "get_image") Contacts.PHOTO_URI else Contacts.PHOTO_THUMBNAIL_URI
        val uri = lookup(context, id, column)
        return if (uri.isNullOrEmpty()) ok(JSONObject.NULL) else ok(JSONObject().put("uri", uri))
    }
    if (method.startsWith("get_")) {
        val key = method.removePrefix("get_")
        val value = scalar(context, raw, key)
        return if (value == null) ok(JSONObject.NULL) else ok(value)
    }
    if (method.startsWith("set_")) {
        val key = method.removePrefix("set_")
        val patch = JSONObject().put("id", id).put(key, body.opt("value"))
        return write(context, patch.toString(), replace = false)
    }
    if (method == "add_phone") {
        val phone = body.optJSONObject("phone") ?: return err("invalid_payload", "Phone number is required")
        if (phone.optString("number").isEmpty()) return err("invalid_payload", "Phone number is required")
        return ok(insertData(context, raw, phoneValues(phone)))
    }
    if (method == "add_email") {
        val email = body.optJSONObject("email") ?: return err("invalid_payload", "Email is required")
        if (email.optString("email").isEmpty()) return err("invalid_payload", "Email is required")
        return ok(insertData(context, raw, emailValues(email)))
    }
    if (method.startsWith("delete_")) {
        val item = body.optString("item_id")
        if (item.isEmpty()) return err("invalid_payload", "Missing parameter: item_id")
        val removed = context.contentResolver.delete(Data.CONTENT_URI, "${Data._ID}=?", arrayOf(item))
        if (removed == 0) return err("not_found", "Item with id $item could not be found")
        return ok(JSONObject.NULL)
    }
    return err("unavailable", "$method is not available")
}

private fun insertName(context: Context, rawId: String, body: JSONObject) {
    val values = ContentValues()
    var any = false
    for ((json, column) in nameColumns) {
        if (body.has(json)) {
            values.put(column, body.optString(json))
            any = true
        }
    }
    if (!any) return
    values.put(Data.RAW_CONTACT_ID, rawId)
    values.put(Data.MIMETYPE, StructuredName.CONTENT_ITEM_TYPE)
    context.contentResolver.insert(Data.CONTENT_URI, values)
}

private fun insertOrg(context: Context, rawId: String, body: JSONObject) {
    val keys = listOf("company", "job_title", "department", "phonetic_company_name")
    if (keys.none { body.has(it) }) return
    val values = ContentValues()
    values.put(Data.RAW_CONTACT_ID, rawId)
    values.put(Data.MIMETYPE, Organization.CONTENT_ITEM_TYPE)
    values.put(Organization.COMPANY, body.optString("company"))
    values.put(Organization.TITLE, body.optString("job_title"))
    values.put(Organization.DEPARTMENT, body.optString("department"))
    values.put(Organization.PHONETIC_NAME, body.optString("phonetic_company_name"))
    context.contentResolver.insert(Data.CONTENT_URI, values)
}

private fun insertText(context: Context, rawId: String, mime: String, column: String, value: String) {
    if (value.isEmpty()) return
    val values = ContentValues()
    values.put(Data.RAW_CONTACT_ID, rawId)
    values.put(Data.MIMETYPE, mime)
    values.put(column, value)
    context.contentResolver.insert(Data.CONTENT_URI, values)
}

private fun insertBirthday(context: Context, rawId: String, date: JSONObject) {
    val values = ContentValues()
    values.put(Data.RAW_CONTACT_ID, rawId)
    values.put(Data.MIMETYPE, Event.CONTENT_ITEM_TYPE)
    values.put(Event.TYPE, Event.TYPE_BIRTHDAY)
    values.put(Event.START_DATE, isoDate(date))
    context.contentResolver.insert(Data.CONTENT_URI, values)
}

private val nameColumns = listOf(
    "given_name" to StructuredName.GIVEN_NAME,
    "family_name" to StructuredName.FAMILY_NAME,
    "middle_name" to StructuredName.MIDDLE_NAME,
    "prefix" to StructuredName.PREFIX,
    "suffix" to StructuredName.SUFFIX,
    "phonetic_given_name" to StructuredName.PHONETIC_GIVEN_NAME,
    "phonetic_family_name" to StructuredName.PHONETIC_FAMILY_NAME,
    "phonetic_middle_name" to StructuredName.PHONETIC_MIDDLE_NAME,
)

private fun putText(context: Context, raw: String, mime: String, column: String, body: JSONObject, key: String, replace: Boolean) {
    if (!body.has(key) && !replace) return
    val value = if (body.isNull(key)) "" else body.optString(key, "")
    val values = ContentValues()
    values.put(column, value)
    val updated = context.contentResolver.update(
        Data.CONTENT_URI,
        values,
        "${Data.RAW_CONTACT_ID}=? AND ${Data.MIMETYPE}=?",
        arrayOf(raw, mime),
    )
    if (updated == 0 && value.isNotEmpty()) {
        values.put(Data.RAW_CONTACT_ID, raw)
        values.put(Data.MIMETYPE, mime)
        context.contentResolver.insert(Data.CONTENT_URI, values)
    }
}

private fun replaceList(context: Context, raw: String, mime: String, rows: JSONArray?, fill: (JSONObject) -> ContentValues) {
    context.contentResolver.delete(Data.CONTENT_URI, "${Data.RAW_CONTACT_ID}=? AND ${Data.MIMETYPE}=?", arrayOf(raw, mime))
    if (rows == null) return
    for (i in 0 until rows.length()) {
        val values = fill(rows.getJSONObject(i))
        values.put(Data.RAW_CONTACT_ID, raw)
        context.contentResolver.insert(Data.CONTENT_URI, values)
    }
}

private fun phoneValues(phone: JSONObject): ContentValues {
    val values = ContentValues()
    values.put(Data.MIMETYPE, Phone.CONTENT_ITEM_TYPE)
    values.put(Phone.NUMBER, phone.optString("number"))
    values.put(Phone.TYPE, phoneType(phone.optString("label")))
    if (phone.optString("label").isNotEmpty()) values.put(Phone.LABEL, phone.optString("label"))
    values.put(Phone.IS_PRIMARY, if (phone.optBoolean("is_primary")) 1 else 0)
    return values
}

private fun emailValues(email: JSONObject): ContentValues {
    val values = ContentValues()
    values.put(Data.MIMETYPE, Email.CONTENT_ITEM_TYPE)
    values.put(Email.ADDRESS, email.optString("email"))
    values.put(Email.TYPE, phoneType(email.optString("label")))
    values.put(Email.IS_PRIMARY, if (email.optBoolean("is_primary")) 1 else 0)
    return values
}

private fun phoneType(label: String): Int = when (label.lowercase()) {
    "home" -> Phone.TYPE_HOME
    "work" -> Phone.TYPE_WORK
    "mobile" -> Phone.TYPE_MOBILE
    "other" -> Phone.TYPE_OTHER
    else -> Phone.TYPE_CUSTOM
}

private fun phoneJson(cursor: android.database.Cursor): JSONObject {
    return JSONObject()
        .put("id", cursor.getString(cursor.getColumnIndexOrThrow(Phone._ID)))
        .put("label", cursor.getString(cursor.getColumnIndexOrThrow(Phone.LABEL)) ?: "mobile")
        .put("number", cursor.getString(cursor.getColumnIndexOrThrow(Phone.NUMBER)) ?: "")
        .put("is_primary", cursor.getInt(cursor.getColumnIndexOrThrow(Phone.IS_PRIMARY)) == 1)
}

private fun emailJson(cursor: android.database.Cursor): JSONObject {
    return JSONObject()
        .put("id", cursor.getString(cursor.getColumnIndexOrThrow(Email._ID)))
        .put("label", cursor.getString(cursor.getColumnIndexOrThrow(Email.LABEL)) ?: "")
        .put("email", cursor.getString(cursor.getColumnIndexOrThrow(Email.ADDRESS)) ?: "")
        .put("is_primary", cursor.getInt(cursor.getColumnIndexOrThrow(Email.IS_PRIMARY)) == 1)
}

private fun addressJson(cursor: android.database.Cursor): JSONObject {
    return JSONObject()
        .put("id", cursor.getString(cursor.getColumnIndexOrThrow(StructuredPostal._ID)))
        .put("street", cursor.getString(cursor.getColumnIndexOrThrow(StructuredPostal.STREET)) ?: "")
        .put("city", cursor.getString(cursor.getColumnIndexOrThrow(StructuredPostal.CITY)) ?: "")
        .put("region", cursor.getString(cursor.getColumnIndexOrThrow(StructuredPostal.REGION)) ?: "")
        .put("postal_code", cursor.getString(cursor.getColumnIndexOrThrow(StructuredPostal.POSTCODE)) ?: "")
        .put("country", cursor.getString(cursor.getColumnIndexOrThrow(StructuredPostal.COUNTRY)) ?: "")
}

private fun queryKind(context: Context, contactId: String, uri: android.net.Uri, map: (android.database.Cursor) -> JSONObject): JSONArray {
    val rows = JSONArray()
    fun read(selection: String, arg: String) {
        context.contentResolver.query(uri, null, selection, arrayOf(arg), null)?.use { cursor ->
            while (cursor.moveToNext()) rows.put(map(cursor))
        }
    }
    read("${Data.CONTACT_ID}=?", contactId)
    if (rows.length() == 0) {
        val raw = rawId(context, contactId)
        if (raw != null) read("${Data.RAW_CONTACT_ID}=?", raw)
    }
    return rows
}

private fun insertData(context: Context, raw: String, values: ContentValues): String {
    values.put(Data.RAW_CONTACT_ID, raw)
    val uri = context.contentResolver.insert(Data.CONTENT_URI, values)
    return uri?.lastPathSegment ?: ""
}

private fun contactJson(context: Context, id: String, fields: JSONArray?): JSONObject {
    val row = JSONObject().put("id", id)
    fun keep(name: String): Boolean {
        if (fields == null || fields.length() == 0) return true
        for (i in 0 until fields.length()) if (fields.optString(i) == name) return true
        return false
    }
    if (keep("full_name")) row.put("full_name", displayName(context, id) ?: "")
    if (keep("is_favourite")) row.put("is_favourite", starred(context, id))
    if (keep("phones")) row.put("phones", queryKind(context, id, Phone.CONTENT_URI, ::phoneJson))
    if (keep("emails")) row.put("emails", queryKind(context, id, Email.CONTENT_URI, ::emailJson))
    val raw = rawId(context, id)
    if (raw != null) {
        for ((json, _) in nameColumns) {
            if (keep(json)) {
                val value = scalar(context, raw, json)
                if (value != null) row.put(json, value)
            }
        }
        if (keep("company")) scalar(context, raw, "company")?.let { row.put("company", it) }
        if (keep("job_title")) scalar(context, raw, "job_title")?.let { row.put("job_title", it) }
        if (keep("note")) scalar(context, raw, "note")?.let { row.put("note", it) }
    }
    return row
}

private fun scalar(context: Context, raw: String, key: String): String? {
    val (mime, column) = when (key) {
        "given_name" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.GIVEN_NAME
        "family_name" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.FAMILY_NAME
        "middle_name" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.MIDDLE_NAME
        "prefix" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.PREFIX
        "suffix" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.SUFFIX
        "phonetic_given_name" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.PHONETIC_GIVEN_NAME
        "phonetic_family_name" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.PHONETIC_FAMILY_NAME
        "phonetic_middle_name" -> StructuredName.CONTENT_ITEM_TYPE to StructuredName.PHONETIC_MIDDLE_NAME
        "company" -> Organization.CONTENT_ITEM_TYPE to Organization.COMPANY
        "job_title" -> Organization.CONTENT_ITEM_TYPE to Organization.TITLE
        "department" -> Organization.CONTENT_ITEM_TYPE to Organization.DEPARTMENT
        "phonetic_company_name" -> Organization.CONTENT_ITEM_TYPE to Organization.PHONETIC_NAME
        "nickname" -> Nickname.CONTENT_ITEM_TYPE to Nickname.NAME
        "note" -> Note.CONTENT_ITEM_TYPE to Note.NOTE
        "birthday" -> return birthday(context, raw)
        else -> return null
    }
    return dataValue(context, raw, mime, column)
}

private fun birthday(context: Context, raw: String): String? = dataValue(context, raw, Event.CONTENT_ITEM_TYPE, Event.START_DATE)

private fun dataValue(context: Context, raw: String, mime: String, column: String): String? {
    context.contentResolver.query(
        Data.CONTENT_URI,
        arrayOf(column),
        "${Data.RAW_CONTACT_ID}=? AND ${Data.MIMETYPE}=?",
        arrayOf(raw, mime),
        null,
    )?.use { cursor ->
        if (cursor.moveToFirst()) return cursor.getString(0)
    }
    return null
}

private fun displayName(context: Context, id: String): String? = lookup(context, id, Contacts.DISPLAY_NAME)

private fun starred(context: Context, id: String): Boolean = lookup(context, id, Contacts.STARRED) == "1"

private fun lookup(context: Context, id: String, column: String): String? {
    context.contentResolver.query(Contacts.CONTENT_URI, arrayOf(column), "${Contacts._ID}=?", arrayOf(id), null)?.use { cursor ->
        if (cursor.moveToFirst()) return cursor.getString(0)
    }
    return null
}

private fun exists(context: Context, id: String): Boolean = displayName(context, id) != null || rawId(context, id) != null

private fun rawId(context: Context, contactId: String): String? {
    context.contentResolver.query(RawContacts.CONTENT_URI, arrayOf(RawContacts._ID), "${RawContacts.CONTACT_ID}=?", arrayOf(contactId), null)?.use { cursor ->
        if (cursor.moveToFirst()) return cursor.getString(0)
    }
    context.contentResolver.query(RawContacts.CONTENT_URI, arrayOf(RawContacts._ID), "${RawContacts._ID}=?", arrayOf(contactId), null)?.use { cursor ->
        if (cursor.moveToFirst()) return cursor.getString(0)
    }
    return null
}

private fun contactIdForRaw(context: Context, rawId: String): String? {
    context.contentResolver.query(RawContacts.CONTENT_URI, arrayOf(RawContacts.CONTACT_ID), "${RawContacts._ID}=?", arrayOf(rawId), null)?.use { cursor ->
        if (cursor.moveToFirst()) return cursor.getString(0)
    }
    return null
}

private fun page(rows: JSONArray, body: JSONObject): JSONArray {
    val offset = body.optInt("offset", 0)
    val limit = body.optInt("limit", 0)
    val sliced = JSONArray()
    var index = 0
    for (i in 0 until rows.length()) {
        if (i < offset) continue
        if (limit > 0 && index >= limit) break
        sliced.put(rows.get(i))
        index += 1
    }
    return sliced
}

private fun isoDate(date: JSONObject): String {
    val year = date.optInt("year", 0)
    val month = date.optInt("month", 0)
    val day = date.optInt("day", 0)
    return if (year > 0) String.format("%04d-%02d-%02d", year, month, day) else String.format("--%02d-%02d", month, day)
}

private fun hasContacts(context: Context): Boolean {
    val read = context.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
    val write = context.checkSelfPermission(Manifest.permission.WRITE_CONTACTS) == PackageManager.PERMISSION_GRANTED
    return read && write
}

private fun permissionJson(context: Context): JSONObject {
    val granted = hasContacts(context)
    return JSONObject()
        .put("can_ask_again", !granted)
        .put("expires", "never")
        .put("granted", granted)
        .put("status", if (granted) "granted" else "undetermined")
        .put("access_privileges", if (granted) "all" else "none")
}

private fun permissionDenied(): String = err("permission_denied", "Contacts permission is required to do this operation")

private fun payload(raw: String): JSONObject? {
    if (raw.isBlank()) return JSONObject()
    return try {
        JSONObject(raw)
    } catch (_: Exception) {
        null
    }
}

private fun ok(value: Any): String = JSONObject().put("ok", true).put("data", value).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()
