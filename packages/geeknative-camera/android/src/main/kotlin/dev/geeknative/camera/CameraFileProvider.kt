package dev.geeknative.camera

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/** Serves one cache JPEG to the device camera app. The camera writes the full-resolution photo here. */
class CameraFileProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    override fun getType(uri: Uri): String {
        val name = fileFor(uri)?.name ?: return "application/octet-stream"
        return if (name.endsWith(".mp4")) "video/mp4" else "image/jpeg"
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor? {
        val file = fileFor(uri) ?: return null
        val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val cursor = MatrixCursor(columns)
        val row = arrayOfNulls<Any>(columns.size)
        for (index in columns.indices) {
            row[index] = when (columns[index]) {
                OpenableColumns.DISPLAY_NAME -> file.name
                OpenableColumns.SIZE -> file.length()
                else -> null
            }
        }
        cursor.addRow(row)
        return cursor
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val file = fileFor(uri) ?: throw FileNotFoundException(uri.toString())
        file.parentFile?.mkdirs()
        if (!file.exists()) file.createNewFile()
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?,
    ): Int = 0

    private fun fileFor(uri: Uri): File? {
        val appContext = context ?: return null
        return fileFor(appContext, uri)
    }

    companion object {
        fun uri(context: Context, file: File): Uri {
            return Uri.Builder()
                .scheme("content")
                .authority(authority(context))
                .appendPath("cache")
                .appendPath(file.name)
                .build()
        }

        private fun authority(context: Context): String =
            "${context.packageName}.geeknative.camera.fileprovider"

        private fun fileFor(context: Context, uri: Uri): File? {
            if (uri.authority != authority(context)) return null
            if (uri.pathSegments.firstOrNull() != "cache") return null
            val name = uri.lastPathSegment ?: return null
            if (name.contains('/') || name.contains('\\') || name.contains("..")) return null
            val dir = File(context.cacheDir, "geeknative-camera")
            val file = File(dir, name)
            val dirPath = dir.canonicalPath
            val filePath = file.canonicalPath
            if (filePath != dirPath && !filePath.startsWith(dirPath + File.separator)) return null
            return file
        }
    }
}
