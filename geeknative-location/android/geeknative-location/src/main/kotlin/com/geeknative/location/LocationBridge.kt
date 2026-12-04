package com.geeknative.location

import com.sun.jna.Library
import com.sun.jna.Native
import com.sun.jna.Pointer

/** The generated native entry points. Application code never calls these. */
internal interface LocationBridge {
    fun handle(inputJson: String): String
    fun takeEvents(): String
    fun reset(): String
    fun close() {}
}

private interface LocationNative : Library {
    fun geeknative_location_new(): Pointer
    fun geeknative_location_handle(engine: Pointer, input: String): Pointer
    fun geeknative_location_take_events(engine: Pointer): Pointer
    fun geeknative_location_free(engine: Pointer)
    fun geeknative_location_free_string(ptr: Pointer)
}

/** Loads `libgeeknative_location` from the AAR `jniLibs` (or `jna.library.path` in tests). */
internal class JnaLocationBridge : LocationBridge {
    private val native: LocationNative = Native.load("geeknative_location", LocationNative::class.java)
    private val engine: Pointer = native.geeknative_location_new()
    private var closed = false

    override fun handle(inputJson: String): String = read(native.geeknative_location_handle(engine, inputJson))
    override fun takeEvents(): String = read(native.geeknative_location_take_events(engine))
    override fun reset(): String = handle("""{"protocol":1,"kind":"reset"}""")

    override fun close() {
        if (closed) return
        closed = true
        native.geeknative_location_free(engine)
    }

    private fun read(ptr: Pointer): String {
        val text = ptr.getString(0)
        native.geeknative_location_free_string(ptr)
        return text
    }
}
