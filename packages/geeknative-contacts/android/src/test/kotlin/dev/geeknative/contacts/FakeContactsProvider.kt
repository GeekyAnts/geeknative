package dev.geeknative.contacts

import android.content.ContentProvider
import android.content.ContentUris
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.Contacts
import android.provider.ContactsContract.Data
import android.provider.ContactsContract.RawContacts

/**
 * In-memory contacts store for unit tests. Robolectric does not ship a contacts provider for a library module.
 */
class FakeContactsProvider : ContentProvider() {
    private val raws = mutableListOf<ContentValues>()
    private val rows = mutableListOf<ContentValues>()
    private var nextId = 1L

    override fun onCreate(): Boolean = true

    override fun insert(uri: Uri, values: ContentValues?): Uri {
        val stored = ContentValues(values)
        val id = nextId++
        stored.put("_id", id)
        return if (uri.toString().contains("raw_contact")) {
            stored.put(RawContacts.CONTACT_ID, id)
            raws.add(stored)
            ContentUris.withAppendedId(RawContacts.CONTENT_URI, id)
        } else {
            rows.add(stored)
            ContentUris.withAppendedId(Data.CONTENT_URI, id)
        }
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor {
        val text = uri.toString()
        val source = when {
            text.contains("raw_contact") -> raws
            text.endsWith("/contacts") || text.contains("/contacts/") -> contactRows()
            text.contains("/phones") -> rows.filter { it.getAsString(Data.MIMETYPE) == Phone.CONTENT_ITEM_TYPE }
            text.contains("/emails") -> rows.filter { it.getAsString(Data.MIMETYPE) == Email.CONTENT_ITEM_TYPE }
            else -> rows
        }
        val matched = source.filter { matches(it, selection, selectionArgs) }
        val columns = projection?.toList() ?: matched.flatMap { it.keySet() }.distinct().ifEmpty { listOf("_id") }
        val cursor = MatrixCursor(columns.toTypedArray())
        for (row in matched) {
            cursor.addRow(columns.map { column -> row.get(column) })
        }
        return cursor
    }

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun getType(uri: Uri): String = Contacts.CONTENT_ITEM_TYPE

    private fun contactRows(): List<ContentValues> = raws.map { raw ->
        ContentValues().apply {
            put(Contacts._ID, raw.getAsLong(RawContacts.CONTACT_ID))
            put(Contacts.DISPLAY_NAME, "")
            put(Contacts.STARRED, 0)
        }
    }

    private fun matches(row: ContentValues, selection: String?, args: Array<out String>?): Boolean {
        if (selection.isNullOrEmpty()) return true
        val parts = selection.split(" AND ")
        val values = args ?: emptyArray()
        parts.forEachIndexed { index, part ->
            val column = part.substringBefore("=").trim()
            val expected = values.getOrNull(index) ?: return false
            val actual = row.get(column)?.toString() ?: return false
            if (part.contains("LIKE")) {
                val needle = expected.trim('%')
                if (!actual.contains(needle)) return false
            } else if (actual != expected) {
                return false
            }
        }
        return true
    }
}
