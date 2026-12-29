package dev.geeknative.imagepicker

import android.content.Intent
import android.net.Uri
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.Continuation
import kotlin.coroutines.resume

internal class PickerRequest(
    val id: Long,
    val camera: Boolean,
    val front: Boolean,
    val allowsMultiple: Boolean,
    val selectionLimit: Int,
    val mediaTypes: String,
    val file: File?,
    val libraryIntent: Intent?,
    private val continuation: Continuation<PickerOutcome>,
) {
    private val settled = AtomicBoolean(false)

    fun finish(outcome: PickerOutcome) {
        if (!settled.compareAndSet(false, true)) return
        ImagePickerSession.drop(id)
        continuation.resume(outcome)
    }
}

internal sealed class PickerOutcome {
    data object Canceled : PickerOutcome()
    data class CameraFile(val file: File) : PickerOutcome()
    data class Library(val uris: List<Uri>) : PickerOutcome()
    data class Failed(val message: String) : PickerOutcome()
}

internal object ImagePickerSession {
    private val nextId = AtomicLong(1)
    private var current: PickerRequest? = null

    fun begin(
        camera: Boolean,
        front: Boolean,
        allowsMultiple: Boolean,
        selectionLimit: Int,
        mediaTypes: String,
        file: File?,
        libraryIntent: Intent?,
        continuation: Continuation<PickerOutcome>,
    ): PickerRequest {
        val request = PickerRequest(
            nextId.getAndIncrement(),
            camera,
            front,
            allowsMultiple,
            selectionLimit,
            mediaTypes,
            file,
            libraryIntent,
            continuation,
        )
        val previous = current
        current = request
        previous?.finish(PickerOutcome.Canceled)
        return request
    }

    fun current(): PickerRequest? = current

    fun abandon(id: Long) {
        drop(id)
    }

    fun drop(id: Long) {
        if (current?.id == id) current = null
    }
}
