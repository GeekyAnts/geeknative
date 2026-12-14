package dev.geeknative.documentpicker

import android.content.Intent
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.Continuation
import kotlin.coroutines.resume

internal class PickerRequest(
    val id: Long,
    val options: DocumentPickOptions,
    val intent: Intent,
    private val continuation: Continuation<PickerOutcome>,
) {
    private val settled = AtomicBoolean(false)

    fun finish(outcome: PickerOutcome) {
        if (!settled.compareAndSet(false, true)) return
        DocumentPickerSession.drop(id)
        continuation.resume(outcome)
    }
}

internal sealed class PickerOutcome {
    data object Canceled : PickerOutcome()
    data class Picked(val uris: List<android.net.Uri>) : PickerOutcome()
}

internal object DocumentPickerSession {
    private val nextId = AtomicLong(1)
    private var current: PickerRequest? = null

    fun begin(
        options: DocumentPickOptions,
        intent: Intent,
        continuation: Continuation<PickerOutcome>,
    ): PickerRequest {
        val request = PickerRequest(nextId.getAndIncrement(), options, intent, continuation)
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
