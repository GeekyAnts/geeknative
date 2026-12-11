package dev.geeknative.filesystem

import android.content.Context
import android.os.Build
import android.util.Base64
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.URI
import java.net.URISyntaxException
import java.nio.file.Files
import java.nio.file.attribute.BasicFileAttributes
import java.security.MessageDigest

/**
 * Host plugin for `geeknative_file_system`. One `invoke` entry, same JSON envelope as a native module.
 * Document is [Context.getFilesDir] and cache is [Context.getCacheDir]. Bundle is null.
 */
object FileSystemPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        val payload = try {
            JSONObject(payloadJson.ifBlank { "{}" })
        } catch (_: JSONException) {
            return err("invalid_argument", "Payload is not JSON")
        }
        return try {
            when (method) {
                "get_paths" -> ok(paths(context))
                "get_disk_space" -> ok(diskSpace(context))
                "file_create" -> {
                    createFile(context, payload)
                    ok(null)
                }
                "file_write" -> {
                    writeFile(context, payload)
                    ok(null)
                }
                "file_read_text" -> ok(readBytes(context, requireUri(payload)).toString(Charsets.UTF_8))
                "file_read_bytes" -> ok(Base64.encodeToString(readBytes(context, requireUri(payload)), Base64.NO_WRAP))
                "file_delete" -> {
                    remove(context, requireUri(payload), file = true)
                    ok(null)
                }
                "file_info" -> ok(info(context, requireUri(payload), file = true, md5 = payload.optBoolean("md5", false)))
                "file_copy" -> {
                    transfer(context, payload, file = true, move = false)
                    ok(null)
                }
                "file_move" -> {
                    transfer(context, payload, file = true, move = true)
                    ok(null)
                }
                "file_rename" -> {
                    rename(context, payload, file = true)
                    ok(null)
                }
                "directory_create" -> {
                    createDirectory(context, payload)
                    ok(null)
                }
                "directory_delete" -> {
                    remove(context, requireUri(payload), file = false)
                    ok(null)
                }
                "directory_list" -> ok(list(context, requireUri(payload)))
                "directory_info" -> ok(info(context, requireUri(payload), file = false, md5 = false))
                "directory_copy" -> {
                    transfer(context, payload, file = false, move = false)
                    ok(null)
                }
                "directory_move" -> {
                    transfer(context, payload, file = false, move = true)
                    ok(null)
                }
                "directory_rename" -> {
                    rename(context, payload, file = false)
                    ok(null)
                }
                else -> err("method_not_found", "Unknown file_system method '$method'")
            }
        } catch (error: Failure) {
            err(error.code, error.message ?: error.code)
        } catch (error: IOException) {
            err("io_error", error.message ?: "File system request failed")
        }
    }

    private fun paths(context: Context): JSONObject = JSONObject()
        .put("document", toUri(context.filesDir))
        .put("cache", toUri(context.cacheDir))
        .put("bundle", JSONObject.NULL)

    private fun diskSpace(context: Context): JSONObject {
        val stat = android.os.StatFs(context.filesDir.absolutePath)
        return JSONObject()
            .put("available", stat.availableBytes)
            .put("total", stat.totalBytes)
    }

    private fun createFile(context: Context, payload: JSONObject) {
        val file = locate(context, requireUri(payload))
        if (isStorageRoot(context, file)) throw Failure("not_a_file", "Path is a directory")
        if (file.isDirectory) throw Failure("not_a_file", "Path is a directory")
        if (file.exists()) {
            if (!payload.optBoolean("overwrite", false)) throw Failure("already_exists", "Path already exists")
            file.writeBytes(ByteArray(0))
            return
        }
        ensureParent(file, payload.optBoolean("intermediates", false))
        if (!file.createNewFile()) throw Failure("io_error", "Could not create the file")
    }

    private fun writeFile(context: Context, payload: JSONObject) {
        val hasText = payload.has("text") && !payload.isNull("text")
        val hasBase64 = payload.has("base64") && !payload.isNull("base64")
        if (hasText == hasBase64) throw Failure("invalid_argument", "file_write needs exactly one of text or base64")
        val bytes = if (hasText) {
            payload.getString("text").toByteArray(Charsets.UTF_8)
        } else {
            decodeBase64(payload.getString("base64"))
        }
        val file = locate(context, requireUri(payload))
        if (!file.exists()) throw Failure("not_found", "Path does not exist")
        if (file.isDirectory) throw Failure("not_a_file", "Path is a directory")
        file.writeBytes(bytes)
    }

    private fun readBytes(context: Context, uri: String): ByteArray {
        val file = locate(context, uri)
        if (!file.exists()) throw Failure("not_found", "Path does not exist")
        if (file.isDirectory) throw Failure("not_a_file", "Path is a directory")
        return file.readBytes()
    }

    private fun remove(context: Context, uri: String, file: Boolean) {
        val target = locate(context, uri)
        if (!file && isStorageRoot(context, target)) throw Failure("invalid_argument", "Cannot delete a storage root")
        if (!target.exists()) throw Failure("not_found", "Path does not exist")
        if (file) {
            if (target.isDirectory) throw Failure("not_a_file", "Path is a directory")
            if (!target.delete()) throw Failure("io_error", "Could not delete the file")
            return
        }
        if (!target.isDirectory) throw Failure("not_a_directory", "Path is not a directory")
        if (!target.deleteRecursively()) throw Failure("io_error", "Could not delete the directory")
    }

    private fun info(context: Context, uri: String, file: Boolean, md5: Boolean): JSONObject {
        val target = locate(context, uri)
        if (!target.exists()) return emptyInfo(toUri(target))
        if (file && target.isDirectory) throw Failure("not_a_file", "Path is a directory")
        if (!file && !target.isDirectory) throw Failure("not_a_directory", "Path is not a directory")
        val (modified, created) = times(target)
        val digest = if (md5 && target.isFile) md5Hex(target.readBytes()) else null
        return JSONObject()
            .put("exists", true)
            .put("uri", toUri(target))
            .put("size", if (target.isFile) target.length() else JSONObject.NULL)
            .put("modification_time", modified)
            .put("creation_time", created)
            .put("md5", digest ?: JSONObject.NULL)
    }

    private fun createDirectory(context: Context, payload: JSONObject) {
        val directory = locate(context, requireUri(payload))
        if (directory.exists()) {
            if (!directory.isDirectory) throw Failure("not_a_directory", "Path is not a directory")
            if (!payload.optBoolean("overwrite", false)) throw Failure("already_exists", "Path already exists")
            return
        }
        val intermediates = payload.optBoolean("intermediates", false)
        if (intermediates) {
            if (!directory.mkdirs()) throw Failure("io_error", "Could not create the directory")
            return
        }
        ensureParent(directory, intermediates = false)
        if (!directory.mkdir()) throw Failure("io_error", "Could not create the directory")
    }

    private fun list(context: Context, uri: String): JSONArray {
        val directory = locate(context, uri)
        if (!directory.exists()) throw Failure("not_found", "Path does not exist")
        if (!directory.isDirectory) throw Failure("not_a_directory", "Path is not a directory")
        val children = directory.listFiles() ?: throw Failure("io_error", "Could not list the directory")
        val entries = JSONArray()
        children.sortedBy { it.name }.forEach { child ->
            entries.put(
                JSONObject()
                    .put("uri", toUri(child))
                    .put("name", child.name)
                    .put("kind", if (child.isDirectory) "directory" else "file"),
            )
        }
        return entries
    }

    private fun transfer(context: Context, payload: JSONObject, file: Boolean, move: Boolean) {
        val from = payload.optString("from", "")
        val to = payload.optString("to", "")
        if (from.isEmpty() || to.isEmpty()) throw Failure("invalid_argument", "from and to must be file:// paths")
        val source = locate(context, from)
        val destination = locate(context, to)
        if (!file && isStorageRoot(context, destination)) throw Failure("invalid_argument", "Cannot replace a storage root")
        if (sameOrInside(source, destination)) throw Failure("io_error", "Cannot copy a path into itself")
        if (!source.exists()) throw Failure("not_found", "Path does not exist")
        if (file && source.isDirectory) throw Failure("not_a_file", "Path is a directory")
        if (!file && !source.isDirectory) throw Failure("not_a_directory", "Path is not a directory")
        if (destination.exists()) throw Failure("already_exists", "Path already exists")
        ensureParent(destination, intermediates = false)
        if (move && source.renameTo(destination)) return
        copyRecursively(source, destination)
        if (move && !source.deleteRecursively()) throw Failure("io_error", "Could not remove the source")
    }

    private fun rename(context: Context, payload: JSONObject, file: Boolean) {
        val name = payload.optString("name", "")
        if (!isSingleSegment(name)) throw Failure("invalid_argument", "name must be a single path segment")
        val source = locate(context, requireUri(payload))
        if (isStorageRoot(context, source)) throw Failure("invalid_argument", "Cannot rename a storage root")
        val parent = source.parentFile ?: throw Failure("invalid_argument", "Cannot rename a storage root")
        val destination = File(parent, name)
        locate(context, toUri(destination))
        transfer(
            context,
            JSONObject().put("from", toUri(source)).put("to", toUri(destination)),
            file,
            move = true,
        )
    }

    private fun copyRecursively(source: File, destination: File) {
        if (source.isDirectory) {
            if (!destination.mkdir()) throw Failure("io_error", "Could not create the directory")
            val children = source.listFiles() ?: throw Failure("io_error", "Could not list the directory")
            children.forEach { child -> copyRecursively(child, File(destination, child.name)) }
            return
        }
        source.copyTo(destination, overwrite = false)
    }

    private fun ensureParent(file: File, intermediates: Boolean) {
        val parent = file.parentFile ?: throw Failure("invalid_argument", "URI must be a file:// path")
        if (parent.isDirectory) return
        if (parent.exists()) throw Failure("not_a_directory", "Path is not a directory")
        if (!intermediates) throw Failure("not_found", "Parent directory does not exist")
        if (!parent.mkdirs()) throw Failure("io_error", "Could not create parent directories")
    }

    private fun locate(context: Context, uri: String): File {
        val file = File(parsePath(uri)).canonicalFile
        val document = context.filesDir.canonicalFile
        val cache = context.cacheDir.canonicalFile
        if (within(document, file) || within(cache, file)) return file
        throw Failure("path_escapes_root", "Path is outside document and cache")
    }

    private fun isStorageRoot(context: Context, file: File): Boolean {
        val path = file.canonicalPath
        return path == context.filesDir.canonicalPath || path == context.cacheDir.canonicalPath
    }

    private fun within(root: File, file: File): Boolean {
        val rootPath = root.path
        val path = file.path
        return path == rootPath || path.startsWith(rootPath + File.separator)
    }

    private fun sameOrInside(source: File, destination: File): Boolean {
        val from = source.path
        val to = destination.path
        return to == from || to.startsWith(from + File.separator)
    }

    private fun parsePath(uri: String): String {
        if (!uri.startsWith("file://")) throw Failure("invalid_argument", "URI must be a file:// path")
        val path = try {
            URI(uri).path
        } catch (_: URISyntaxException) {
            null
        } ?: throw Failure("invalid_argument", "URI must be a file:// path")
        if (!path.startsWith("/")) throw Failure("invalid_argument", "URI must be a file:// path")
        return path
    }

    private fun toUri(file: File): String = "file://${file.canonicalPath}"

    private fun isSingleSegment(name: String): Boolean {
        return name.isNotEmpty() && name != "." && name != ".." && !name.contains('/') && !name.contains('\\')
    }

    private fun decodeBase64(value: String): ByteArray {
        if (!value.matches(Regex("^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$"))) {
            throw Failure("invalid_argument", "base64 is not valid")
        }
        return try {
            Base64.decode(value, Base64.DEFAULT)
        } catch (_: IllegalArgumentException) {
            throw Failure("invalid_argument", "base64 is not valid")
        }
    }

    private fun md5Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("MD5").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun times(file: File): Pair<Double, Double> {
        val modified = file.lastModified() / 1000.0
        if (Build.VERSION.SDK_INT < 26) return modified to modified
        return try {
            val attributes = Files.readAttributes(file.toPath(), BasicFileAttributes::class.java)
            (attributes.lastModifiedTime().toMillis() / 1000.0) to (attributes.creationTime().toMillis() / 1000.0)
        } catch (_: IOException) {
            modified to modified
        }
    }

    private fun emptyInfo(uri: String): JSONObject = JSONObject()
        .put("exists", false)
        .put("uri", uri)
        .put("size", JSONObject.NULL)
        .put("modification_time", JSONObject.NULL)
        .put("creation_time", JSONObject.NULL)
        .put("md5", JSONObject.NULL)

    private fun requireUri(payload: JSONObject): String {
        val uri = payload.optString("uri", "")
        if (uri.isEmpty()) throw Failure("invalid_argument", "uri must be a file:// path")
        return uri
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()

    private class Failure(val code: String, message: String) : Exception(message)
}
