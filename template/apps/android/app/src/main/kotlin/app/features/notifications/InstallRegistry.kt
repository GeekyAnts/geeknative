package app.features.notifications

import android.content.Context
import android.util.Log
import app.generated.AppIdentity
import com.google.firebase.FirebaseApp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.messaging.FirebaseMessaging

private const val PREFS = "installs"
private const val TOKEN_KEY = "token"

/**
 * Writes this install when Firebase has issued a token.
 * Does nothing until `google-services.json` is in the app module.
 */
object InstallRegistry {
    fun ready(context: Context): Boolean =
        context.resources.getIdentifier("google_app_id", "string", context.packageName) != 0

    fun sync(context: Context, enabled: Boolean) {
        if (!ready(context)) return
        if (FirebaseApp.getApps(context).isEmpty()) FirebaseApp.initializeApp(context)
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { token -> save(context, token, enabled) }
            .addOnFailureListener { error -> Log.e("FCM", "token failed", error) }
    }

    private fun save(context: Context, token: String, enabled: Boolean) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val previous = prefs.getString(TOKEN_KEY, null)
        val firestore = FirebaseFirestore.getInstance()
        firestore.collection(AppIdentity.INSTALLS_COLLECTION).document(token)
            .set(
                mapOf(
                    "token" to token,
                    "platform" to "android",
                    "enabled" to enabled,
                    "userId" to "",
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
}
