package dev.geeknative.medialibrary

import android.Manifest
import android.app.Application
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class MediaLibraryHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(MediaLibraryPlugin.invoke(context, "crop", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
    }

    @Test
    fun permissionStartsDeniedAndAGrantIsRead() = runBlocking {
        val denied = JSONObject(MediaLibraryPlugin.invoke(context, "get_permission", "{}"))
        assertEquals("denied", denied.getString("data"))
        val assets = JSONObject(MediaLibraryPlugin.invoke(context, "get_assets", """{"first":20,"media_type":"photo"}"""))
        assertFalse(assets.getBoolean("ok"))
        assertEquals("permission_denied", assets.getString("code"))

        shadowOf(context).grantPermissions(Manifest.permission.READ_MEDIA_IMAGES)
        val granted = JSONObject(MediaLibraryPlugin.invoke(context, "get_permission", "{}"))
        assertEquals("granted", granted.getString("data"))
        val page = JSONObject(MediaLibraryPlugin.invoke(context, "get_assets", """{"first":20,"media_type":"photo"}"""))
        assertTrue(page.getBoolean("ok"))
        assertEquals(0, page.getJSONObject("data").getJSONArray("assets").length())
    }

    @Test
    fun selectedPhotosAreLimited() {
        shadowOf(context).grantPermissions(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        assertEquals("limited", MediaLibraryPlugin.readPermission(context))
        assertTrue(MediaLibraryPlugin.canRead(context))
    }

    @Test
    fun aQueryReadsTheCursor() {
        val query = parseQuery("""{"first":10,"after":"offset:40","media_type":"video","album_id":"trip","sort":"creation_time_asc"}""")!!
        assertEquals(10, query.first)
        assertEquals(40, query.offset)
        assertEquals("video", query.mediaType)
        assertEquals("trip", query.albumId)
        val empty = parseQuery("""{"first":0}""")!!
        assertEquals(20, empty.first)
        assertEquals("photo", empty.mediaType)
    }

    @Test
    fun createAlbumReturnsTheTitleAsTheId() = runBlocking {
        val body = JSONObject(MediaLibraryPlugin.invoke(context, "create_album", """{"title":"Trip"}"""))
        assertTrue(body.getBoolean("ok"))
        assertEquals("Trip", body.getJSONObject("data").getString("id"))
        assertEquals(0, body.getJSONObject("data").getInt("asset_count"))
    }

    @Test
    fun writePermissionIsGrantedOnModernAndroid() = runBlocking {
        val body = JSONObject(MediaLibraryPlugin.invoke(context, "request_write_permission", "{}"))
        assertEquals("granted", body.getString("data"))
    }
}
