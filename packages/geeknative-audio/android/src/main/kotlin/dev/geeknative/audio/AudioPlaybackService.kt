package dev.geeknative.audio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder

/** Keeps playback alive when `should_play_in_background` is set. */
class AudioPlaybackService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startInForeground(41, "Playing audio")
        return START_STICKY
    }
}

/** Shows the required microphone foreground notification while background recording is on. */
class AudioRecordingService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startInForeground(42, "Recording audio")
        return START_STICKY
    }
}

private fun Service.startInForeground(id: Int, text: String) {
    val channel = "geeknative.audio"
    if (Build.VERSION.SDK_INT >= 26) {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(channel, "Audio", NotificationManager.IMPORTANCE_LOW))
    }
    val notification = Notification.Builder(this, channel)
        .setContentTitle(text)
        .setSmallIcon(android.R.drawable.ic_media_play)
        .build()
    if (Build.VERSION.SDK_INT >= 29) {
        startForeground(id, notification, if (id == 42) android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
        startForeground(id, notification)
    }
}
