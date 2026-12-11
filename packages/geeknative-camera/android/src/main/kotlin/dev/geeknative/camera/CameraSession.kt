package dev.geeknative.camera

import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.Continuation
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

internal class CameraRequest(
    val id: Long,
    val file: File,
    val front: Boolean,
    private val continuation: Continuation<ByteArray>,
) {
    private val settled = AtomicBoolean(false)

    fun succeed(bytes: ByteArray) = settle(Result.success(bytes))

    fun fail(error: Exception) = settle(Result.failure(error))

    private fun settle(result: Result<ByteArray>) {
        if (!settled.compareAndSet(false, true)) return
        CameraSession.drop(id)
        result.fold(continuation::resume, continuation::resumeWithException)
    }
}

internal object CameraSession {
    private val nextId = AtomicLong(1)
    private var current: CameraRequest? = null

    fun begin(file: File, front: Boolean, continuation: Continuation<ByteArray>): CameraRequest {
        val request = CameraRequest(nextId.getAndIncrement(), file, front, continuation)
        val previous = current
        current = request
        previous?.fail(CameraFailure("camera_unavailable", "Another capture replaced this one"))
        return request
    }

    fun current(): CameraRequest? = current

    fun abandon(id: Long) {
        drop(id)
    }

    fun drop(id: Long) {
        if (current?.id == id) current = null
    }
}
