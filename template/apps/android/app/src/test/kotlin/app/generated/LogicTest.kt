package app.generated

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

class LogicTest {
    @Test
    fun formatGreeting_includesTheName() {
        System.setProperty("uniffi.component.logic.libraryOverride", hostLibrary().absolutePath)
        assertEquals("Hello, Ada", formatGreeting("Ada"))
    }

    /** The host cdylib from `make gen`. An Android .so cannot load in the JVM that runs unit tests. */
    private fun hostLibrary(): File {
        val dir = File("../../../../logic/target/sdk/target/debug").takeIf { it.isDirectory }
            ?: File("../../../logic/target/sdk/target/debug")
        val library = listOf("liblogic.dylib", "liblogic.so", "logic.dll")
            .map { File(dir, it) }
            .firstOrNull { it.isFile }
        return library ?: error("Shared logic library is missing. Run `make gen`.")
    }
}
