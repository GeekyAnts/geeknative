package com.geeknative.location

/**
 * Native location operations. The engine returns actions; this type performs them.
 * Callbacks must carry the request id and generation the action supplied.
 */
internal interface LocationSource {
    fun getCurrent(requestId: String, generation: Long, accuracy: String, timeoutMs: Long, maximumAgeMs: Long)
    fun getLastKnown(requestId: String, generation: Long)
    fun startUpdates(sessionId: String, generation: Long, accuracy: String, distanceInterval: Double, timeIntervalMs: Long)
    fun stopUpdates(sessionId: String, generation: Long)
    fun updateConfig(sessionId: String, generation: Long, accuracy: String, distanceInterval: Double, timeIntervalMs: Long)
    fun close()
}

internal interface LocationSink {
    fun onPermission(requestId: String, status: String, canAskAgain: Boolean, precise: Boolean)
    fun onProviderStatus(status: String)
    fun onCurrent(requestId: String, generation: Long, location: GeoLocation?, code: String?, message: String?)
    fun onUpdate(sessionId: String, generation: Long, location: GeoLocation)
    fun onFailed(requestId: String?, sessionId: String?, generation: Long, code: String, message: String)
    fun onForeground(foreground: Boolean)
}
