package dev.geeknative.devtools

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import org.json.JSONObject

/** Debug metrics panel. Release builds render nothing. */
@Composable
fun DebugOverlay() {
    if (!BuildConfig.DEBUG) return
    DebugOverlayLive()
}

@Composable
private fun DebugOverlayLive() {
    var open by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var sortByDuration by remember { mutableStateOf(false) }
    var expanded by remember { mutableStateOf<String?>(null) }
    var snapshot by remember { mutableStateOf(ComponentTracker.snapshot()) }

    LaunchedEffect(Unit) {
        while (true) {
            snapshot = ComponentTracker.snapshot()
            delay(500)
        }
    }

    Box(modifier = Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.BottomEnd) {
        if (!open) {
            Button(onClick = { open = true }) {
                Text("UI updates ${snapshot.optLong("totalUpdates")}")
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp)
                    .background(Color(0xFF111111), RoundedCornerShape(16.dp))
                    .padding(12.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("UI updates", color = Color.White)
                    Text("Close", color = Color.White, modifier = Modifier.clickable { open = false })
                }
                val paused = snapshot.optBoolean("paused")
                Text(
                    "${snapshot.optLong("totalUpdates")} executions · ${snapshot.optJSONArray("components")?.length() ?: 0} components" +
                        if (paused) " · paused" else "",
                    color = Color.White,
                )
                OutlinedTextField(value = query, onValueChange = { query = it }, label = { Text("Search") })
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { sortByDuration = false }) { Text("Sort updates") }
                    Button(onClick = { sortByDuration = true }) { Text("Sort duration") }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = {
                        if (paused) ComponentTracker.resume() else ComponentTracker.pause()
                        snapshot = ComponentTracker.snapshot()
                    }) { Text(if (paused) "Resume" else "Pause") }
                    Button(onClick = {
                        ComponentTracker.reset()
                        snapshot = ComponentTracker.snapshot()
                    }) { Text("Reset") }
                }
                Text("Slow components", color = Color.White)
                componentRows(snapshot, "", true).take(3).forEach { row ->
                    Text(
                        "${row.optString("component")}: ${"%.2f".format(row.optDouble("maxDurationMs"))} ms",
                        color = Color.White,
                    )
                }
                componentRows(snapshot, query, sortByDuration).forEach { row ->
                    val name = row.optString("component")
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable { expanded = if (expanded == name) null else name },
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(name, color = Color.White)
                        Text("${row.optLong("updates")} · ${"%.2f".format(row.optDouble("lastDurationMs"))} ms", color = Color.White)
                    }
                    if (expanded == name) {
                        val instances = row.optJSONArray("instances")
                        if (instances != null) {
                            for (index in 0 until instances.length()) {
                                val instance = instances.getJSONObject(index)
                                Text(
                                    "${instance.optString("instanceId")} · ${instance.optLong("updates")}",
                                    color = Color.White,
                                    modifier = Modifier.padding(start = 12.dp),
                                )
                            }
                        }
                    }
                }
                Text("Recent", color = Color.White)
                val history = snapshot.optJSONArray("history")
                if (history != null) {
                    val start = (history.length() - 8).coerceAtLeast(0)
                    for (index in history.length() - 1 downTo start) {
                        val event = history.getJSONObject(index)
                        Text(
                            "${event.optString("component")} · ${event.optString("reason")}",
                            color = Color.White,
                        )
                    }
                }
            }
        }
    }
}

private fun componentRows(snapshot: JSONObject, query: String, sortByDuration: Boolean): List<JSONObject> {
    val array = snapshot.optJSONArray("components") ?: return emptyList()
    val rows = mutableListOf<JSONObject>()
    for (index in 0 until array.length()) {
        val row = array.getJSONObject(index)
        if (query.isBlank() || row.optString("component").contains(query, ignoreCase = true)) {
            rows += row
        }
    }
    return if (sortByDuration) {
        rows.sortedByDescending { it.optDouble("maxDurationMs") }
    } else {
        rows.sortedByDescending { it.optLong("updates") }
    }
}
