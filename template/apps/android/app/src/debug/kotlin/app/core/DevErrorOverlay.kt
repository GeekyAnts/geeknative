package app.core

import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import app.generated.LogicErrorObserver
import app.generated.setLogicErrorObserver
import java.net.InetSocketAddress
import java.net.ServerSocket
import org.json.JSONObject

private data class DevErrorReport(
    val kind: String,
    val message: String,
    val location: String?,
    val at: String?,
    val trace: String?,
)

private object DevErrorState {
    var report by mutableStateOf<DevErrorReport?>(null)

    fun show(json: String) {
        report = parseDevError(json)
    }

    fun dismiss() {
        report = null
    }
}

/** Debug panel for a shared-logic failure or a rebuild failure pushed by `make run`. */
@Composable
fun DevErrorOverlay() {
    val report = DevErrorState.report ?: return
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(16.dp)
            .background(Color(0xEB, 0x3A, 0x2F))
            .padding(12.dp)
            .verticalScroll(rememberScrollState()),
    ) {
        TextButton(onClick = { DevErrorState.dismiss() }) {
            Text("Dismiss", color = Color.White)
        }
        Text(if (report.kind == "build") "Build error" else "Logic error", color = Color.White)
        Text(report.message, color = Color.White)
        report.location?.let { Text(it, color = Color.White, fontFamily = FontFamily.Monospace) }
        report.at?.let { Text("in $it", color = Color.White, fontFamily = FontFamily.Monospace) }
        report.trace?.let { Text(it, color = Color.White, fontFamily = FontFamily.Monospace) }
    }
}

object DevErrorSupport {
    private val observer = DevErrorObserver()
    @Volatile private var started = false

    fun start() {
        if (started) return
        started = true
        try {
            setLogicErrorObserver(observer)
        } catch (_: Throwable) {
            // The host library is missing in a JVM preview. The terminal log still works after a real launch.
        }
        Thread({ listen() }, "geeknative-dev-error").apply { isDaemon = true }.start()
    }

    private fun listen() {
        try {
            val server = ServerSocket()
            server.reuseAddress = true
            server.bind(InetSocketAddress("127.0.0.1", 47321))
            val main = Handler(Looper.getMainLooper())
            while (true) {
                val socket = server.accept()
                val text = socket.getInputStream().bufferedReader().readText()
                socket.close()
                main.post { DevErrorState.show(text) }
            }
        } catch (_: Throwable) {
            // The port is taken, or this process is a preview. The run terminal still has the report.
        }
    }
}

private class DevErrorObserver : LogicErrorObserver {
    override fun onError(reportJson: String) {
        val json = reportJson
        Handler(Looper.getMainLooper()).post { DevErrorState.show(json) }
    }
}

private fun parseDevError(json: String): DevErrorReport? {
    val parsed = try {
        JSONObject(json)
    } catch (_: Throwable) {
        return null
    }
    val message = parsed.optString("message", "")
    if (message.isEmpty()) return null
    val location = parsed.optJSONObject("location")?.let { loc ->
        val file = loc.optString("file", "")
        if (file.isEmpty()) null else "$file:${loc.optInt("line")}:${loc.optInt("column", 1)}"
    }
    val at = parsed.optString("at", "").ifEmpty { null }
    val trace = parsed.optString("trace", "").ifEmpty { null }
    return DevErrorReport(parsed.optString("kind", "runtime"), message, location, at, trace)
}
