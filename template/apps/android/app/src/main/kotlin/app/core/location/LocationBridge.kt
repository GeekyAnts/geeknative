package app.core.location

import app.generated.locationHandle
import app.generated.locationReset
import app.generated.locationTakeEvents

/** The generated Rust entry points. Application code never calls these. */
internal interface LocationBridge {
    fun handle(inputJson: String): String
    fun takeEvents(): String
    fun reset(): String
}

internal class UniffiLocationBridge : LocationBridge {
    override fun handle(inputJson: String): String = locationHandle(inputJson)
    override fun takeEvents(): String = locationTakeEvents()
    override fun reset(): String = locationReset()
}
