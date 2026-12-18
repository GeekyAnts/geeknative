package dev.geeknative.screencapture

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.Context
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.WindowManager
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume

/**
 * Host plugin for `geeknative_screen_capture`. One `invoke` entry, same JSON envelope as a native module.
 */
object ScreenCapturePlugin {
    private val keys = mutableSetOf<String>()
    private var switcherProtected = false
    private var detecting = false
    private val screenshotCount = AtomicInteger(0)
    private var previousPath = ""
    private var observer: ContentObserver? = null
    private var observerContext: Context? = null
    private var latestActivity: Activity? = null
    private val startedActivities = mutableSetOf<Int>()
    private var callbacksRegistered = false
    private var captureCallback: Any? = null
    private var callbackActivity: Activity? = null

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return onMain {
            if (context is Activity) latestActivity = context
            val result = when (method) {
                "is_available" -> ok(true)
                "prevent_screen_capture" -> prevent(context, payloadJson)
                "allow_screen_capture" -> allow(context, payloadJson)
                "is_screen_capture_prevented" -> ok(keys.isNotEmpty())
                "is_screen_captured" -> ok(false)
                "get_permission", "request_permission" -> ok(permission(context))
                "enable_screenshot_detection" -> enableDetection(context)
                "disable_screenshot_detection" -> disableDetection()
                "take_screenshot_events" -> ok(JSONObject().put("count", screenshotCount.getAndSet(0)))
                "enable_app_switcher_protection" -> enableSwitcher(context, payloadJson)
                "disable_app_switcher_protection" -> disableSwitcher(context)
                else -> err("method_not_found", "Unknown screen capture method '$method'")
            }
            applySecure(context)
            if (detecting) rebindDetection(context)
            result
        }
    }

    private fun prevent(context: Context, payloadJson: String): String {
        val key = stringField(payloadJson, "key")
            ?: return err("invalid_payload", "screen capture key must not be empty")
        if (context !is Activity) {
            return err("screen_capture_unavailable", "The host Context is not an Activity")
        }
        keys.add(key)
        applySecure(context)
        return ok(null)
    }

    private fun allow(context: Context, payloadJson: String): String {
        val key = stringField(payloadJson, "key")
            ?: return err("invalid_payload", "screen capture key must not be empty")
        keys.remove(key)
        applySecure(context)
        return ok(null)
    }

    private fun enableDetection(context: Context): String {
        if (!detectionGranted(context)) {
            val message = if (Build.VERSION.SDK_INT >= 34) {
                "DETECT_SCREEN_CAPTURE was not granted"
            } else if (Build.VERSION.SDK_INT >= 33) {
                "Screenshot detection on this Android version needs READ_MEDIA_IMAGES"
            } else {
                "Screenshot detection on this Android version needs READ_EXTERNAL_STORAGE"
            }
            return err("permission_denied", message)
        }
        if (Build.VERSION.SDK_INT >= 34) {
            val activity = context as? Activity
                ?: return err("screen_capture_unavailable", "The host Context is not an Activity")
            if (!registerCallback(activity)) {
                return err("permission_denied", "DETECT_SCREEN_CAPTURE was not granted")
            }
        } else {
            watchForeground(context)
            registerObserver(context.applicationContext)
        }
        detecting = true
        return ok(null)
    }

    private fun disableDetection(): String {
        detecting = false
        unregisterCallback()
        unregisterObserver()
        return ok(null)
    }

    private fun enableSwitcher(context: Context, payloadJson: String): String {
        if (blurField(payloadJson) == null) {
            return err("invalid_argument", "blur intensity must be a number between 0 and 1")
        }
        if (context !is Activity) {
            return err("screen_capture_unavailable", "The host Context is not an Activity")
        }
        switcherProtected = true
        applySecure(context)
        return ok(null)
    }

    private fun disableSwitcher(context: Context): String {
        switcherProtected = false
        applySecure(context)
        return ok(null)
    }

    private fun applySecure(context: Context) {
        val activity = context as? Activity ?: return
        if (keys.isNotEmpty() || switcherProtected) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    private fun rebindDetection(context: Context) {
        if (Build.VERSION.SDK_INT < 34) return
        val activity = context as? Activity ?: return
        registerCallback(activity)
    }

    @Suppress("NewApi")
    private fun registerCallback(activity: Activity): Boolean {
        if (Build.VERSION.SDK_INT < 34) return false
        val existing = captureCallback as? Activity.ScreenCaptureCallback
        if (callbackActivity === activity && existing != null) return true
        unregisterCallback()
        val callback = Activity.ScreenCaptureCallback { screenshotCount.incrementAndGet() }
        return try {
            activity.registerScreenCaptureCallback(activity.mainExecutor, callback)
            captureCallback = callback
            callbackActivity = activity
            true
        } catch (_: SecurityException) {
            false
        }
    }

    @Suppress("NewApi")
    private fun unregisterCallback() {
        if (Build.VERSION.SDK_INT < 34) return
        val callback = captureCallback as? Activity.ScreenCaptureCallback ?: return
        callbackActivity?.unregisterScreenCaptureCallback(callback)
        captureCallback = null
        callbackActivity = null
    }

    private fun registerObserver(appContext: Context) {
        if (observer != null) return
        val created = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean, uri: Uri?) {
                noteScreenshot(appContext, uri)
            }
        }
        appContext.contentResolver.registerContentObserver(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            true,
            created,
        )
        observer = created
        observerContext = appContext
    }

    private fun unregisterObserver() {
        val created = observer ?: return
        observerContext?.contentResolver?.unregisterContentObserver(created)
        observer = null
        observerContext = null
        previousPath = ""
    }

    private fun noteScreenshot(context: Context, uri: Uri?) {
        if (!detecting || uri == null || !inForeground()) return
        if (!detectionGranted(context)) return
        val path = imagePath(context, uri) ?: return
        val lower = path.lowercase()
        if (!lower.contains("screenshot") || lower.contains(".pending")) return
        if (path == previousPath) return
        previousPath = path
        screenshotCount.incrementAndGet()
    }

    private fun watchForeground(context: Context) {
        if (callbacksRegistered) return
        val app = context.applicationContext as? Application ?: return
        callbacksRegistered = true
        val current = latestActivity
        if (current != null && !current.isFinishing && !current.isDestroyed && current.window.decorView.isAttachedToWindow) {
            startedActivities.add(System.identityHashCode(current))
        }
        app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityStarted(activity: Activity) {
                startedActivities.add(System.identityHashCode(activity))
            }

            override fun onActivityStopped(activity: Activity) {
                startedActivities.remove(System.identityHashCode(activity))
            }

            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
            override fun onActivityResumed(activity: Activity) = Unit
            override fun onActivityPaused(activity: Activity) = Unit
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
            override fun onActivityDestroyed(activity: Activity) = Unit
        })
    }

    private fun inForeground(): Boolean = startedActivities.isNotEmpty()

    private fun imagePath(context: Context, uri: Uri): String? {
        val projection = mutableListOf(MediaStore.Images.Media.DISPLAY_NAME)
        if (Build.VERSION.SDK_INT >= 29) projection.add(MediaStore.Images.Media.RELATIVE_PATH)
        val cursor = try {
            context.contentResolver.query(uri, projection.toTypedArray(), null, null, null)
        } catch (_: SecurityException) {
            return null
        } ?: return null
        cursor.use {
            if (!it.moveToFirst()) return null
            val name = it.getString(0) ?: return null
            val relative = if (it.columnCount > 1) it.getString(1).orEmpty() else ""
            return relative + name
        }
    }

    private fun permission(context: Context): String {
        return if (detectionGranted(context)) "granted" else "denied"
    }

    private fun detectionGranted(context: Context): Boolean {
        return when {
            Build.VERSION.SDK_INT >= 34 -> held(context, Manifest.permission.DETECT_SCREEN_CAPTURE)
            Build.VERSION.SDK_INT >= 33 -> held(context, Manifest.permission.READ_MEDIA_IMAGES)
            else -> held(context, Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    private fun held(context: Context, permission: String): Boolean {
        return context.checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED
    }

    private fun stringField(payloadJson: String, key: String): String? {
        val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
        if (!payload.has(key) || payload.isNull(key)) return null
        return payload.optString(key, "").takeIf { it.isNotEmpty() }
    }

    private fun blurField(payloadJson: String): Double? {
        val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
        if (!payload.has("blur_intensity") || payload.isNull("blur_intensity")) return 0.5
        val value = payload.optDouble("blur_intensity", Double.NaN)
        if (value.isNaN() || value < 0.0 || value > 1.0) return null
        return value
    }

    private suspend fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        return suspendCancellableCoroutine { continuation ->
            Handler(Looper.getMainLooper()).post {
                if (continuation.isActive) continuation.resume(block())
            }
        }
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
