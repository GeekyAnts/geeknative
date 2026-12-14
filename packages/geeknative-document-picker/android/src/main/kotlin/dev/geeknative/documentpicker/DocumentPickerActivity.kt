package dev.geeknative.documentpicker

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/** Hands `ACTION_OPEN_DOCUMENT` a request started by [DocumentPickerPlugin]. */
class DocumentPickerActivity : Activity() {
    private var requestId: Long = 0
    private var launched = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val request = DocumentPickerSession.current()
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
        val request = DocumentPickerSession.current()?.takeIf { it.id == requestId } ?: run {
            finish()
            return
        }
        launched = true
        if (request.intent.resolveActivity(packageManager) == null) {
            request.finish(PickerOutcome.Canceled)
            finish()
            return
        }
        @Suppress("DEPRECATION")
        startActivityForResult(request.intent, REQUEST_OPEN)
    }

    internal fun deliverResult(resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        onActivityResult(REQUEST_OPEN, resultCode, data)
    }

    @Deprecated("Activity Result registration needs a ComponentActivity this package does not use.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        val request = DocumentPickerSession.current()?.takeIf { it.id == requestId }
        if (request == null) {
            finish()
            return
        }
        if (resultCode != RESULT_OK) {
            request.finish(PickerOutcome.Canceled)
        } else {
            val uris = DocumentIntents.urisFrom(data)
            if (uris.isEmpty()) request.finish(PickerOutcome.Canceled) else request.finish(PickerOutcome.Picked(uris))
        }
        finish()
    }

    private companion object {
        const val REQUEST_OPEN = 1
    }
}
