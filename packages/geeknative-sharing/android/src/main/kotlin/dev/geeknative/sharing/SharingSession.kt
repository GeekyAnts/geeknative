package dev.geeknative.sharing

import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.Continuation
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

internal class ShareRequest(
    val id: Long,
    val file: File,
    val mimeType: String?,
    val dialogTitle: String?,
    private val continuation: Continuation<Unit>,
) {
    private val settled = AtomicBoolean(false)

    fun succeed() = settle(Result.success(Unit))

    fun fail(error: Exception) = settle(Result.failure(error))

    private fun settle(result: Result<Unit>) {
        if (!settled.compareAndSet(false, true)) return
        SharingSession.drop(id)
        result.fold(continuation::resume, continuation::resumeWithException)
    }
}

internal object SharingSession {
    private val nextId = AtomicLong(1)
    private val open = AtomicBoolean(false)

    @Volatile
    private var current: ShareRequest? = null

    fun tryBegin(): Boolean = open.compareAndSet(false, true)

    fun end() {
        open.set(false)
    }

    fun attach(
        file: File,
        mimeType: String?,
        dialogTitle: String?,
        continuation: Continuation<Unit>,
    ): ShareRequest {
        val request = ShareRequest(nextId.getAndIncrement(), file, mimeType, dialogTitle, continuation)
        current = request
        return request
    }

    fun current(): ShareRequest? = current

    fun abandon(id: Long) {
        drop(id)
    }

    fun drop(id: Long) {
        if (current?.id == id) current = null
    }

    fun markBusyForTest() {
        open.set(true)
    }

    fun resetForTest() {
        open.set(false)
        current = null
    }
}
