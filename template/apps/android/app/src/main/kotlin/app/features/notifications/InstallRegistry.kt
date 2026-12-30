package app.features.notifications

import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import android.util.Log
import app.generated.AppIdentity
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.messaging.FirebaseMessaging

private const val PREFS = "installs"
private const val TOKEN_KEY = "token"
private const val REGISTERED_AT = "registeredAt"
private const val USER_ID = "userId"

/**
 * Writes this install when Firebase has issued a token.
 * Does nothing until `google-services.json` is in the app module.
 */
object InstallRegistry {
    private var appCheckReady = false

    fun ready(context: Context): Boolean =
        context.resources.getIdentifier("google_app_id", "string", context.packageName) != 0

    /** Associates this install with a signed-in person. The next [sync] writes it. */
    fun setUserId(context: Context, userId: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(USER_ID, userId).apply()
    }

    fun sync(context: Context, enabled: Boolean) {
        if (!ready(context)) return
        prepare(context)
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { token -> save(context, token, enabled) }
            .addOnFailureListener { error -> Log.e("FCM", "token failed", error) }
    }

    private fun save(context: Context, token: String, enabled: Boolean) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val previous = prefs.getString(TOKEN_KEY, null)
        val registeredAt = prefs.getString(REGISTERED_AT, null) ?: java.time.Instant.now().toString().also {
            prefs.edit().putString(REGISTERED_AT, it).apply()
        }
        val firestore = FirebaseFirestore.getInstance()
        firestore.collection(AppIdentity.INSTALLS_COLLECTION).document(token)
            .set(
                mapOf(
                    "token" to token,
                    "platform" to "android",
                    "deviceLabel" to deviceLabel(),
                    "enabled" to enabled,
                    "userId" to (prefs.getString(USER_ID, "") ?: ""),
                    "registeredAt" to registeredAt,
                    "updatedAt" to FieldValue.serverTimestamp(),
                ),
                SetOptions.merge(),
            )
            .addOnSuccessListener {
                prefs.edit().putString(TOKEN_KEY, token).apply()
                if (previous != null && previous != token) {
                    firestore.collection(AppIdentity.INSTALLS_COLLECTION).document(previous).delete()
                }
            }
            .addOnFailureListener { error -> Log.e("FCM", "install save failed", error) }
    }

    private fun prepare(context: Context) {
        if (FirebaseApp.getApps(context).isEmpty()) FirebaseApp.initializeApp(context)
        if (appCheckReady) return
        val debug = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val factory = if (debug) DebugAppCheckProviderFactory.getInstance() else PlayIntegrityAppCheckProviderFactory.getInstance()
        FirebaseAppCheck.getInstance().installAppCheckProviderFactory(factory)
        appCheckReady = true
    }

    private fun deviceLabel(): String {
        val manufacturer = Build.MANUFACTURER.trim()
        val model = Build.MODEL.trim()
        val label = listOf(manufacturer, model)
            .filter { it.isNotEmpty() && !it.equals("unknown", ignoreCase = true) }
            .distinct()
            .joinToString(" ")
        return label.ifEmpty { "Unknown device" }
    }
}
