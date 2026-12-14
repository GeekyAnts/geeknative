package dev.geeknative.sharing

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/** Presents the system share sheet and resolves when it closes, including a dismissal. */
class SharingActivity : Activity() {
    private var requestId: Long = 0
    private var launched = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val request = SharingSession.current()
        if (request == null) {
            finish()
            return
        }
        requestId = request.id
        if (savedInstanceState != null) launched = true
    }

    override fun onResume() {
        super.onResume()
        if (launched) return
        val request = SharingSession.current()?.takeIf { it.id == requestId } ?: run {
            finish()
            return
        }
        launched = true
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(SharingIntents.launch(this, request), REQUEST_SHARE)
        } catch (error: Exception) {
            request.fail(error)
            finish()
        }
    }

    @Deprecated("Activity Result contracts need an AndroidX dependency this package does not take.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_SHARE) return
        SharingSession.current()?.takeIf { it.id == requestId }?.succeed()
        finish()
    }

    private companion object {
        const val REQUEST_SHARE = 8524
    }
}
