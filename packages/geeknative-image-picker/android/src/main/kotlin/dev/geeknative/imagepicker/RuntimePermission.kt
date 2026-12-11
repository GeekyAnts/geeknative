package dev.geeknative.imagepicker

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.resume
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * Shows the system permission dialog and resumes once the user answers it.
 */
internal object RuntimePermission {
    private val requests = ConcurrentHashMap<Long, Array<String>>()
    private val pending = ConcurrentHashMap<Long, CancellableContinuation<Unit>>()
    private val ids = AtomicLong(1)

    fun permissionsFor(id: Long): Array<String>? = requests[id]

    suspend fun ask(context: Context, permissions: Array<String>) {
        if (permissions.isEmpty()) return
        suspendCancellableCoroutine { continuation ->
            val id = ids.getAndIncrement()
            requests[id] = permissions
            pending[id] = continuation
            continuation.invokeOnCancellation {
                requests.remove(id)
                pending.remove(id)
            }
            val start = {
                try {
                    val activity = context as? Activity
                    val intent = Intent(context, ImagePickerPermissionActivity::class.java)
                        .putExtra(ImagePickerPermissionActivity.EXTRA_ID, id)
                    if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    (activity ?: context.applicationContext).startActivity(intent)
                } catch (_: Exception) {
                    finish(id)
                }
            }
            if (Looper.myLooper() == Looper.getMainLooper()) start() else Handler(Looper.getMainLooper()).post(start)
        }
    }

    fun finish(id: Long) {
        requests.remove(id)
        val continuation = pending.remove(id) ?: return
        if (continuation.isActive) continuation.resume(Unit)
    }
}

class ImagePickerPermissionActivity : Activity() {
    private var id: Long = -1
    private var asked = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        id = intent.getLongExtra(EXTRA_ID, -1L)
        if (RuntimePermission.permissionsFor(id) == null) {
            finish()
            return
        }
        asked = savedInstanceState?.getBoolean(STATE_ASKED) == true
    }

    override fun onResume() {
        super.onResume()
        if (asked || isFinishing) return
        val permissions = RuntimePermission.permissionsFor(id) ?: run {
            finish()
            return
        }
        asked = true
        // Wait until this activity is the focused window. A request made too early returns denied with no dialog.
        window.decorView.post {
            if (isFinishing) {
                RuntimePermission.finish(id)
                return@post
            }
            requestPermissions(permissions, REQUEST)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(STATE_ASKED, asked)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST) return
        RuntimePermission.finish(id)
        finish()
    }

    override fun onDestroy() {
        if (isFinishing) RuntimePermission.finish(id)
        super.onDestroy()
    }

    companion object {
        const val EXTRA_ID = "geeknative.imagepicker.permission.id"
        private const val REQUEST = 43
        private const val STATE_ASKED = "asked"
    }
}
