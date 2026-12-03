package com.geeknative.location

import com.sun.jna.Library
import com.sun.jna.Native
import com.sun.jna.Pointer

/** The generated native entry points. Application code never calls these. */
internal interface LocationBridge {
    fun handle(inputJson: String): String
    fun takeEvents(): String
    fun reset(): String
}

private interface LocationNative : Library {
    fun geeknative_location_handle(input: String): Pointer
    fun geeknative_location_take_events(): Pointer
    fun geeknative_location_reset(): Pointer
    fun geeknative_location_free(ptr: Pointer)
}

/** Loads `libgeeknative_location` from the AAR `jniLibs` (or `jna.library.path` in tests). */
internal class JnaLocationBridge : LocationBridge {
    private val native: LocationNative = Native.load("geeknative_location", LocationNative::class.java)

    override fun handle(inputJson: String): String = read(native.geeknative_location_handle(inputJson))
    override fun takeEvents(): String = read(native.geeknative_location_take_events())
    override fun reset(): String = read(native.geeknative_location_reset())

    private fun read(ptr: Pointer): String {
        val text = ptr.getString(0)
        native.geeknative_location_free(ptr)
        return text
    }
}
