package app.core

import android.os.Handler
import android.os.Looper
import app.generated.realtimeHandle
import app.generated.realtimeTakeEvents
import app.generated.setLogicAuthToken
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject

/** One decoded realtime frame. `payload` is the JSON text of the frame Rust accepted. */
data class RealtimeEvent(val kind: String, val id: String?, val payload: String)

/**
 * Thin WebSocket shell. Rust (`sdk::ws`) decides when to connect, authenticate, resume, ping, and reconnect.
 */
object LogicRealtime {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client by lazy { OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).build() }
    private var socket: WebSocket? = null
    private var wait: Job? = null
    private var generation = 0
    private var closedGeneration = -1

    /** Called after an inbound text frame. The repository drains [takeEvents] from here. */
    var onEvents: (() -> Unit)? = null

    fun start() {
        handle("""{"kind":"start"}""")
    }

    fun stop() {
        handle("""{"kind":"stop"}""")
    }

    fun background() {
        handle("""{"kind":"background"}""")
    }

    fun foreground() {
        handle("""{"kind":"foreground"}""")
    }

    /** Stores the bearer token Rust sends on the next open, and attaches to `sdk::http`. Pass null to clear it. */
    fun setAuthToken(token: String?) {
        setLogicAuthToken(token)
    }

    fun takeEvents(): List<RealtimeEvent> {
        val rows = JSONArray(realtimeTakeEvents())
        return buildList {
            for (index in 0 until rows.length()) {
                val row = rows.getJSONObject(index)
                val id = if (row.isNull("id")) null else row.optString("id").ifEmpty { null }
                add(
                    RealtimeEvent(
                        kind = row.getString("kind"),
                        id = id,
                        payload = row.opt("payload")?.toString() ?: "{}",
                    ),
                )
            }
        }
    }

    private fun handle(event: String, notify: Boolean = false) {
        val actions = JSONArray(realtimeHandle(event, System.currentTimeMillis()))
        for (index in 0 until actions.length()) {
            val action = actions.getJSONObject(index)
            when (action.getString("op")) {
                "connect" -> open(action.getString("url"))
                "send" -> socket?.send(action.getString("text"))
                "close" -> closeCurrent()
                "wait" -> schedule(action.optLong("untilMs"))
            }
        }
        if (notify) {
            onEvents?.let { listener -> Handler(Looper.getMainLooper()).post(listener) }
        }
    }

    private fun open(url: String) {
        val previous = socket
        socket = null
        generation += 1
        previous?.cancel()
        val gen = generation
        val request = Request.Builder().url(url).build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (gen == generation) handle("""{"kind":"opened"}""")
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (gen != generation) return
                handle(JSONObject().put("kind", "text").put("text", text).toString(), notify = true)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                reportClosed(gen)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                reportClosed(gen)
            }
        })
    }

    private fun closeCurrent() {
        val current = socket
        socket = null
        current?.close(1001, "close")
    }

    private fun reportClosed(gen: Int) {
        if (gen != generation || closedGeneration == gen) return
        closedGeneration = gen
        socket = null
        handle("""{"kind":"closed"}""")
    }

    private fun schedule(untilMs: Long) {
        wait?.cancel()
        wait = null
        if (untilMs <= 0L) return
        wait = scope.launch {
            val delayMs = untilMs - System.currentTimeMillis()
            if (delayMs > 0) delay(delayMs)
            handle("""{"kind":"tick"}""")
        }
    }
}
