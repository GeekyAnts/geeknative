package dev.geeknative.medialibrary

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import java.io.File
import java.io.FileInputStream
import org.json.JSONArray
import org.json.JSONObject

/**
 * Host plugin for `geeknative_media_library`. One `invoke` entry, same JSON envelope as a native module.
 * Reads and writes MediaStore. An album is a `Pictures/<id>` relative path. It is listed once it has an asset.
 */
object MediaLibraryPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "get_permission" -> ok(readPermission(context))
            "request_permission" -> ok(requestRead(context))
            "request_write_permission" -> ok(requestWrite(context))
            "get_assets" -> getAssets(context, payloadJson)
            "get_asset_info" -> getAssetInfo(context, payloadJson)
            "create_asset" -> createAsset(context, payloadJson)
            "delete_assets" -> deleteAssets(context, payloadJson)
            "get_albums" -> getAlbums(context)
            "create_album" -> createAlbum(payloadJson)
            "add_assets_to_album" -> moveAlbum(context, payloadJson, add = true)
            "remove_assets_from_album" -> moveAlbum(context, payloadJson, add = false)
            else -> err("method_not_found", "Unknown media_library method '$method'")
        }
    }

    internal fun readPermission(context: Context): String {
        if (Build.VERSION.SDK_INT >= 33) {
            val full = held(context, Manifest.permission.READ_MEDIA_IMAGES) ||
                held(context, Manifest.permission.READ_MEDIA_VIDEO) ||
                held(context, Manifest.permission.READ_MEDIA_AUDIO)
            if (full) return "granted"
            if (Build.VERSION.SDK_INT >= 34 && held(context, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)) {
                return "limited"
            }
            return "denied"
        }
        return if (held(context, Manifest.permission.READ_EXTERNAL_STORAGE)) "granted" else "denied"
    }

    internal fun canRead(context: Context): Boolean {
        val state = readPermission(context)
        return state == "granted" || state == "limited"
    }

    private fun held(context: Context, permission: String): Boolean {
        return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
    }

    private suspend fun requestRead(context: Context): String {
        if (canRead(context)) return readPermission(context)
        val permissions = when {
            Build.VERSION.SDK_INT >= 34 -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED,
            )
            Build.VERSION.SDK_INT >= 33 -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_AUDIO,
            )
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        RuntimePermission.ask(context, permissions)
        return readPermission(context)
    }

    private suspend fun requestWrite(context: Context): String {
        if (Build.VERSION.SDK_INT >= 29) return "granted"
        if (held(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)) return "granted"
        RuntimePermission.ask(context, arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE))
        return if (held(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)) "granted" else "denied"
    }

    private fun getAssets(context: Context, payloadJson: String): String {
        if (!canRead(context)) return err("permission_denied", "photo library permission was denied")
        val query = parseQuery(payloadJson) ?: return err("unavailable", "The asset query could not be read")
        return try {
            ok(page(context, query))
        } catch (error: Exception) {
            err("unavailable", error.message ?: "The library could not be read")
        }
    }

    private fun page(context: Context, query: AssetQuery): JSONObject {
        val selection = selection(query)
        val sort = if (query.sort == "creation_time_asc") {
            "${MediaStore.MediaColumns.DATE_ADDED} ASC"
        } else {
            "${MediaStore.MediaColumns.DATE_ADDED} DESC"
        }
        val order = "$sort LIMIT ${query.first + 1} OFFSET ${query.offset}"
        val cursor = context.contentResolver.query(filesUri(), PROJECTION, selection.first, selection.second, order)
            ?: return JSONObject().put("assets", JSONArray()).put("end_cursor", JSONObject.NULL).put("has_next_page", false)
        cursor.use {
            val rows = JSONArray()
            while (it.moveToNext()) rows.put(assetFrom(it))
            val assets = JSONArray()
            val keep = minOf(rows.length(), query.first)
            for (index in 0 until keep) assets.put(rows.get(index))
            val hasNextPage = rows.length() > query.first
            val end = query.offset + assets.length()
            return JSONObject()
                .put("assets", assets)
                .put("end_cursor", if (hasNextPage) "offset:$end" else JSONObject.NULL)
                .put("has_next_page", hasNextPage)
        }
    }

    private fun getAssetInfo(context: Context, payloadJson: String): String {
        if (!canRead(context)) return err("permission_denied", "photo library permission was denied")
        val id = stringField(payloadJson, "id") ?: return err("unavailable", "The asset could not be read")
        val numeric = id.toLongOrNull() ?: return err("unavailable", "The asset is not in the library")
        val uri = ContentUris.withAppendedId(filesUri(), numeric)
        val cursor = context.contentResolver.query(uri, PROJECTION, null, null, null)
            ?: return err("unavailable", "The asset is not in the library")
        cursor.use {
            if (!it.moveToFirst()) return err("unavailable", "The asset is not in the library")
            return ok(assetFrom(it))
        }
    }

    private fun createAsset(context: Context, payloadJson: String): String {
        if (Build.VERSION.SDK_INT < 29 && !held(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
            return err("permission_denied", "photo library write permission was denied")
        }
        val raw = stringField(payloadJson, "local_uri") ?: return err("unavailable", "The asset could not be read")
        val file = fileFor(raw) ?: return err("unavailable", "The asset could not be read")
        if (!file.exists()) return err("unavailable", "The asset could not be read")
        val mime = mimeFor(file)
        val collection = when {
            mime.startsWith("video/") -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            mime.startsWith("audio/") -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
            else -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        }
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            if (Build.VERSION.SDK_INT >= 29) put(MediaStore.MediaColumns.RELATIVE_PATH, "Pictures/")
        }
        val uri = context.contentResolver.insert(collection, values)
            ?: return err("unavailable", "The asset could not be saved")
        return try {
            val output = context.contentResolver.openOutputStream(uri)
                ?: return err("unavailable", "The asset could not be saved")
            output.use { stream -> FileInputStream(file).use { input -> input.copyTo(stream) } }
            val id = ContentUris.parseId(uri).toString()
            ok(JSONObject()
                .put("id", id)
                .put("uri", uri.toString())
                .put("filename", file.name)
                .put("media_type", mediaType(mime))
                .put("width", 0)
                .put("height", 0)
                .put("duration_ms", JSONObject.NULL)
                .put("creation_time_ms", file.lastModified()))
        } catch (error: Exception) {
            context.contentResolver.delete(uri, null, null)
            err("unavailable", error.message ?: "The asset could not be saved")
        }
    }

    private fun deleteAssets(context: Context, payloadJson: String): String {
        if (Build.VERSION.SDK_INT < 29 && !held(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
            return err("permission_denied", "photo library write permission was denied")
        }
        var deleted = 0
        for (id in stringList(payloadJson, "ids")) {
            val numeric = id.toLongOrNull() ?: continue
            deleted += context.contentResolver.delete(ContentUris.withAppendedId(filesUri(), numeric), null, null)
        }
        return ok(deleted)
    }

    private fun getAlbums(context: Context): String {
        if (!canRead(context)) return err("permission_denied", "photo library permission was denied")
        val albums = JSONArray()
        val projection = arrayOf(MediaStore.MediaColumns.BUCKET_ID, MediaStore.MediaColumns.BUCKET_DISPLAY_NAME)
        val cursor = context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            null,
            null,
            null,
        ) ?: return ok(albums)
        val seen = linkedSetOf<String>()
        cursor.use {
            val idIndex = it.getColumnIndex(MediaStore.MediaColumns.BUCKET_ID)
            val nameIndex = it.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME)
            if (idIndex < 0) return ok(albums)
            while (it.moveToNext()) {
                val id = it.getString(idIndex) ?: continue
                if (!seen.add(id)) continue
                val title = if (nameIndex >= 0) it.getString(nameIndex) ?: id else id
                albums.put(JSONObject().put("id", id).put("title", title).put("asset_count", 0))
            }
        }
        return ok(albums)
    }

    private fun createAlbum(payloadJson: String): String {
        val title = stringField(payloadJson, "title")?.trim().orEmpty()
        if (title.isEmpty()) return err("unavailable", "The album title could not be read")
        return ok(JSONObject().put("id", title).put("title", title).put("asset_count", 0))
    }

    private fun moveAlbum(context: Context, payloadJson: String, add: Boolean): String {
        val album = stringField(payloadJson, "album_id") ?: return err("unavailable", "The album is not in the library")
        val path = if (add) "Pictures/$album/" else "Pictures/"
        var changed = 0
        for (id in stringList(payloadJson, "asset_ids")) {
            val numeric = id.toLongOrNull() ?: continue
            val values = ContentValues()
            if (Build.VERSION.SDK_INT >= 29) values.put(MediaStore.MediaColumns.RELATIVE_PATH, path)
            changed += context.contentResolver.update(ContentUris.withAppendedId(filesUri(), numeric), values, null, null)
        }
        return ok(changed)
    }

    private fun assetFrom(cursor: android.database.Cursor): JSONObject {
        fun long(column: String): Long {
            val index = cursor.getColumnIndex(column)
            return if (index >= 0 && !cursor.isNull(index)) cursor.getLong(index) else 0
        }
        fun text(column: String): String {
            val index = cursor.getColumnIndex(column)
            return if (index >= 0 && !cursor.isNull(index)) cursor.getString(index) else ""
        }
        val id = long(MediaStore.MediaColumns._ID)
        val mime = text(MediaStore.MediaColumns.MIME_TYPE)
        val kind = mediaType(mime)
        val duration = long(MediaStore.MediaColumns.DURATION)
        return JSONObject()
            .put("id", id.toString())
            .put("uri", ContentUris.withAppendedId(filesUri(), id).toString())
            .put("filename", text(MediaStore.MediaColumns.DISPLAY_NAME))
            .put("media_type", kind)
            .put("width", long(MediaStore.MediaColumns.WIDTH).toInt())
            .put("height", long(MediaStore.MediaColumns.HEIGHT).toInt())
            .put("duration_ms", if (kind == "video" || kind == "audio") duration else JSONObject.NULL)
            .put("creation_time_ms", long(MediaStore.MediaColumns.DATE_ADDED) * 1000)
    }

    private fun selection(query: AssetQuery): Pair<String, Array<String>?> {
        val type = when (query.mediaType) {
            "video" -> MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
            "audio" -> MediaStore.Files.FileColumns.MEDIA_TYPE_AUDIO
            "photo" -> MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE
            else -> null
        }
        val clauses = mutableListOf<String>()
        val args = mutableListOf<String>()
        if (type == null) {
            clauses += "${MediaStore.Files.FileColumns.MEDIA_TYPE}!=${MediaStore.Files.FileColumns.MEDIA_TYPE_NONE}"
        } else {
            clauses += "${MediaStore.Files.FileColumns.MEDIA_TYPE}=?"
            args += type.toString()
        }
        if (!query.albumId.isNullOrEmpty()) {
            clauses += "${MediaStore.MediaColumns.BUCKET_ID}=?"
            args += query.albumId
        }
        return clauses.joinToString(" AND ") to args.takeIf { it.isNotEmpty() }?.toTypedArray()
    }

    private fun filesUri(): Uri = MediaStore.Files.getContentUri("external")

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

private val PROJECTION = arrayOf(
    MediaStore.MediaColumns._ID,
    MediaStore.MediaColumns.DISPLAY_NAME,
    MediaStore.MediaColumns.MIME_TYPE,
    MediaStore.MediaColumns.WIDTH,
    MediaStore.MediaColumns.HEIGHT,
    MediaStore.MediaColumns.DURATION,
    MediaStore.MediaColumns.DATE_ADDED,
    MediaStore.Files.FileColumns.MEDIA_TYPE,
)

internal data class AssetQuery(
    val first: Int,
    val offset: Int,
    val mediaType: String,
    val albumId: String?,
    val sort: String,
)

internal fun parseQuery(payloadJson: String): AssetQuery? {
    val body = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
    val first = body.optInt("first", 20)
    val after = body.optString("after", "")
    val offset = if (after.startsWith("offset:")) after.removePrefix("offset:").toIntOrNull() ?: 0 else 0
    val album = body.optString("album_id", "").ifEmpty { null }
    return AssetQuery(
        first = if (first > 0) first else 20,
        offset = offset,
        mediaType = body.optString("media_type", "photo"),
        albumId = album,
        sort = body.optString("sort", "creation_time_desc"),
    )
}

private fun stringField(payloadJson: String, key: String): String? {
    val body = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
    val value = body.optString(key, "")
    return value.ifEmpty { null }
}

private fun stringList(payloadJson: String, key: String): List<String> {
    val body = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return emptyList()
    val raw = body.optJSONArray(key) ?: return emptyList()
    return buildList {
        for (index in 0 until raw.length()) {
            val value = raw.optString(index)
            if (value.isNotEmpty()) add(value)
        }
    }
}

private fun fileFor(raw: String): File? {
    val uri = Uri.parse(raw)
    val path = when (uri.scheme) {
        "file" -> uri.path
        null -> raw
        else -> return null
    } ?: return null
    return File(path)
}

private fun mimeFor(file: File): String = when (file.extension.lowercase()) {
    "png" -> "image/png"
    "webp" -> "image/webp"
    "gif" -> "image/gif"
    "mp4" -> "video/mp4"
    "mov" -> "video/quicktime"
    "mp3" -> "audio/mpeg"
    "m4a" -> "audio/mp4"
    else -> "image/jpeg"
}

private fun mediaType(mime: String): String = when {
    mime.startsWith("video/") -> "video"
    mime.startsWith("audio/") -> "audio"
    else -> "photo"
}
