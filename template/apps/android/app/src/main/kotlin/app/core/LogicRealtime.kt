package app.core

import app.generated.realtimeHandle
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

/**
 * Thin WebSocket shell. Rust (`sdk::ws`) decides when to connect, authenticate, resume, ping, and reconnect.
 */
object LogicRealtime {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client by lazy { OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).build() }
    private var socket: WebSocket? = null
    private var wait: Job? = null

    fun start() {
        handle("""{"kind":"start"}""")
    }

    private fun handle(event: String) {
        val actions = JSONArray(realtimeHandle(event, System.currentTimeMillis()))
        for (index in 0 until actions.length()) {
            val action = actions.getJSONObject(index)
            when (action.getString("op")) {
                "connect" -> open(action.getString("url"))
                "send" -> socket?.send(action.getString("text"))
                "close" -> {
                    socket?.close(1001, "close")
                    socket = null
                }
                "wait" -> schedule(action.optLong("untilMs"))
            }
        }
    }

    private fun open(url: String) {
        val request = Request.Builder().url(url).build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                handle("""{"kind":"opened"}""")
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handle(JSONObject().put("kind", "text").put("text", text).toString())
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                handle("""{"kind":"closed"}""")
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                handle("""{"kind":"closed"}""")
            }
        })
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
