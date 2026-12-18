package dev.geeknative.securestore

import android.content.Context
import android.content.SharedPreferences
import androidx.biometric.BiometricManager
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys
import org.json.JSONException
import org.json.JSONObject

/**
 * Host plugin for `geeknative_secure_store`. One `invoke` entry, same JSON envelope as a native module.
 * Values live in encrypted shared preferences. The default preferences name is `SecureStore`.
 * `require_authentication` is refused: a biometric prompt needs an activity this host does not receive.
 */
object SecureStorePlugin {
    /** Unit tests replace the keystore. Production leaves this null. */
    internal var storeOverride: ItemStore? = null

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        if (method == "is_available") return ok(true)
        if (method == "can_use_biometric_authentication") return ok(canUseBiometricAuthentication(context))
        if (method != "set_item" && method != "get_item" && method != "delete_item") {
            return err("method_not_found", "Unknown secure_store method '$method'")
        }
        val payload = try {
            JSONObject(payloadJson.ifBlank { "{}" })
        } catch (_: JSONException) {
            return err("invalid_argument", "Payload is not JSON")
        }
        if (payload.optBoolean("require_authentication", false)) {
            return err("authentication_unavailable", "Biometric authentication is not available on Android")
        }
        val key = payload.optString("key", "")
        if (!payload.has("key") || payload.isNull("key") || key.isEmpty()) {
            return err("invalid_argument", "Key must be a non-empty string")
        }
        val service = payload.optString("keychain_service", "").ifEmpty { "SecureStore" }
        val store = storeOverride ?: EncryptedItemStore(context)
        return try {
            when (method) {
                "set_item" -> {
                    if (!payload.has("value") || payload.isNull("value") || payload.opt("value") !is String) {
                        return err("invalid_argument", "Value must be a string")
                    }
                    store.write(service, key, payload.getString("value"))
                    ok(null)
                }
                "get_item" -> ok(store.read(service, key))
                else -> {
                    store.remove(service, key)
                    ok(null)
                }
            }
        } catch (error: Exception) {
            err("keystore", error.message ?: "Secure store request failed")
        }
    }

    private fun canUseBiometricAuthentication(context: Context): Boolean {
        return try {
            val result = BiometricManager.from(context).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            result == BiometricManager.BIOMETRIC_SUCCESS
        } catch (_: Exception) {
            false
        }
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

internal interface ItemStore {
    fun read(service: String, key: String): String?
    fun write(service: String, key: String, value: String)
    fun remove(service: String, key: String)
}

private class EncryptedItemStore(private val context: Context) : ItemStore {
    override fun read(service: String, key: String): String? = preferences(service).getString(key, null)

    override fun write(service: String, key: String, value: String) {
        preferences(service).edit().putString(key, value).apply()
    }

    override fun remove(service: String, key: String) {
        preferences(service).edit().remove(key).apply()
    }

    private fun preferences(service: String): SharedPreferences {
        val masterKeyAlias = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)
        return EncryptedSharedPreferences.create(
            service,
            masterKeyAlias,
            context,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }
}
