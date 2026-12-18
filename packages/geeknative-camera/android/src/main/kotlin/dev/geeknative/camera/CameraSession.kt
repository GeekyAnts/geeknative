package dev.geeknative.camera

import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.Continuation
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** A finished capture. Photos put the JPEG in [bytes]. Videos leave the file in place and set [keptFile]. */
internal class Captured(val bytes: ByteArray, val keptFile: File? = null)

internal class CameraRequest(
    val id: Long,
    val file: File,
    val front: Boolean,
    val video: Boolean,
    val maxDurationSeconds: Int,
    val quality: String,
    private val continuation: Continuation<Captured>,
) {
    private val settled = AtomicBoolean(false)

    fun succeed(bytes: ByteArray) = settle(Result.success(Captured(bytes)))

    fun succeedKept(file: File) = settle(Result.success(Captured(ByteArray(0), file)))

    fun fail(error: Exception) = settle(Result.failure(error))

    private fun settle(result: Result<Captured>) {
        if (!settled.compareAndSet(false, true)) return
        CameraSession.drop(id)
        result.fold(continuation::resume, continuation::resumeWithException)
    }
}

internal object CameraSession {
    private val nextId = AtomicLong(1)
    private var current: CameraRequest? = null

    fun begin(
        file: File,
        front: Boolean,
        continuation: Continuation<Captured>,
        video: Boolean = false,
        maxDurationSeconds: Int = 0,
        quality: String = "high",
    ): CameraRequest {
        val request = CameraRequest(
            nextId.getAndIncrement(),
            file,
            front,
            video,
            maxDurationSeconds,
            quality,
            continuation,
        )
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
