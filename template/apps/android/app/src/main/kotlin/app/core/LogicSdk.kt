package app.core

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import app.generated.AppConfig
import app.generated.LogicHttpHeader
import app.generated.LogicHttpRequest
import app.generated.LogicHttpResponse
import app.generated.LogicSdkConfig
import app.generated.LogicTransportException
import app.generated.PlatformHttp
import app.generated.PlatformStorage
import app.generated.configureLogicSdk
import app.generated.logicSdkConfig
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext

private val Context.logicDataStore by preferencesDataStore(name = "logic_storage")

/**
 * Wires the shared Rust business logic crate (`logic/`) to Android HTTP (`HttpURLConnection`)
 * and async key-value storage (`DataStore<Preferences>`).
 */
object LogicSdk {
    fun configureLive(
        context: Context,
        config: LogicSdkConfig = AppConfig.logicSdkConfig(),
    ) {
        try {
            configureLogicSdk(
                config = config,
                http = HttpUrlPlatformHttp(),
                storage = DataStorePlatformStorage(context.applicationContext.logicDataStore),
            )
            DevErrorSupport.start()
        } catch (_: Throwable) {
            // Host JVM unit tests or Compose previews before `make gen` fall back gracefully unless logic FFI is called directly.
        }
    }

    fun configurePreview(
        config: LogicSdkConfig = AppConfig.logicSdkConfig(),
        http: PlatformHttp? = null,
        storage: PlatformStorage = InMemoryPlatformStorage(),
    ) {
        try {
            configureLogicSdk(config = config, http = http, storage = storage)
        } catch (_: Throwable) {
            // Compose layout preview JVMs without a host cdylib fall back gracefully until `make gen` runs.
        }
    }
}

class HttpUrlPlatformHttp(
    private val connectTimeoutMs: Int = 15_000,
    private val readTimeoutMs: Int = 30_000,
) : PlatformHttp {
    override suspend fun send(request: LogicHttpRequest): LogicHttpResponse = withContext(Dispatchers.IO) {
        val connection = try {
            (URL(request.url).openConnection() as HttpURLConnection).apply {
                requestMethod = request.method
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                instanceFollowRedirects = true
                for (header in request.headers) {
                    addRequestProperty(header.name, header.value)
                }
            }
        } catch (error: Throwable) {
            throw LogicTransportException.Failed(error.message ?: error.toString())
        }

        try {
            val bodyBytes = request.body?.toByteArray(Charsets.UTF_8)
            if (bodyBytes != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(bodyBytes) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..399) {
                connection.inputStream
            } else {
                connection.errorStream
            }
            val responseBody = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            val headers = mutableListOf<LogicHttpHeader>()
            for ((name, values) in connection.headerFields) {
                if (name == null) continue
                for (value in values) {
                    headers.add(LogicHttpHeader(name = name, value = value))
                }
            }
            LogicHttpResponse(
                status = status,
                headers = headers,
                body = responseBody,
            )
        } catch (error: LogicTransportException) {
            throw error
        } catch (error: Throwable) {
            throw LogicTransportException.Failed(error.message ?: error.toString())
        } finally {
            connection.disconnect()
        }
    }
}

class DataStorePlatformStorage(
    private val dataStore: DataStore<Preferences>,
) : PlatformStorage {
    override suspend fun get(key: String): String? =
        dataStore.data.first()[stringPreferencesKey(key)]

    override suspend fun set(key: String, value: String) {
        dataStore.edit { prefs -> prefs[stringPreferencesKey(key)] = value }
    }

    override suspend fun remove(key: String) {
        dataStore.edit { prefs -> prefs.remove(stringPreferencesKey(key)) }
    }

    override suspend fun clear() {
        dataStore.edit { prefs -> prefs.clear() }
    }
}

class InMemoryPlatformStorage(initial: Map<String, String> = emptyMap()) : PlatformStorage {
    private val entries = ConcurrentHashMap<String, String>(initial)

    override suspend fun get(key: String): String? = entries[key]

    override suspend fun set(key: String, value: String) {
        entries[key] = value
    }

    override suspend fun remove(key: String) {
        entries.remove(key)
    }

    override suspend fun clear() {
        entries.clear()
    }
}
