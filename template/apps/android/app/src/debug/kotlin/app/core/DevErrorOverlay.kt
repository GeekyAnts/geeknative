package app.core

import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import app.R
import app.core.designsystem.AppTheme
import app.core.designsystem.ControlContentPadding
import app.generated.AppRadius
import app.generated.AppSize
import app.generated.AppSpacing
import app.generated.AppTypography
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
    val shape = RoundedCornerShape(AppRadius.lg)
    val onError = AppTheme.colors.onError
    var minimized by remember(report) { mutableStateOf(false) }
    val outside = remember { MutableInteractionSource() }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        if (minimized) {
            Text(
                if (report.kind == "build") "Build error" else "Logic error",
                color = onError,
                style = AppTypography.title,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(AppSpacing.lg)
                    .clip(shape)
                    .background(AppTheme.colors.error)
                    .clickable { minimized = false }
                    .padding(AppSpacing.md),
            )
            return@BoxWithConstraints
        }
        Box(
            Modifier
                .matchParentSize()
                .clickable(interactionSource = outside, indication = null) { minimized = true },
        )
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(AppSpacing.lg)
                .heightIn(max = maxHeight * 0.5f)
                .clip(shape)
                .background(AppTheme.colors.error)
                .padding(AppSpacing.md),
            verticalArrangement = Arrangement.spacedBy(AppSpacing.sm),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(AppSpacing.md),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    if (report.kind == "build") "Build error" else "Logic error",
                    color = onError,
                    style = AppTypography.title,
                    modifier = Modifier.weight(1f),
                )
                Button(
                    onClick = { DevErrorState.dismiss() },
                    modifier = Modifier.height(AppSize.touchTarget),
                    shape = RoundedCornerShape(AppRadius.full),
                    contentPadding = ControlContentPadding,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = onError,
                        contentColor = AppTheme.colors.error,
                    ),
                ) {
                    Text(stringResource(R.string.dev_error_dismiss), style = AppTypography.label)
                }
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(AppSpacing.sm),
            ) {
                Text(report.message, color = onError, style = AppTypography.body)
                report.location?.let { Text(it, color = onError, fontFamily = FontFamily.Monospace, style = AppTypography.body) }
                report.at?.let {
                    Text(
                        stringResource(R.string.dev_error_in_location, it),
                        color = onError,
                        fontFamily = FontFamily.Monospace,
                        style = AppTypography.body,
                    )
                }
                report.trace?.let { Text(it, color = onError, fontFamily = FontFamily.Monospace, style = AppTypography.caption) }
            }
        }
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
