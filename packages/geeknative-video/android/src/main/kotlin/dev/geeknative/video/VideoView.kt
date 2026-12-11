package dev.geeknative.video

import android.content.Context
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.util.AttributeSet
import android.widget.FrameLayout
import android.widget.VideoView as AndroidVideoView

/**
 * Platform player for the source stored by [VideoPlugin].
 * The parent gives this view a size. Logic loads and controls playback through the plugin.
 */
class VideoView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : FrameLayout(context, attrs) {
    private val player = AndroidVideoView(context)
    private var boundUri: String? = null
    private var mediaPlayer: MediaPlayer? = null
    private var applying = false
    private val onChange = { apply() }

    init {
        addView(player, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        player.setOnPreparedListener { prepared ->
            mediaPlayer = prepared
            prepared.isLooping = VideoSession.loop
            applyVolume(prepared)
            applyRate(prepared)
            if (VideoSession.currentTime > 0) player.seekTo((VideoSession.currentTime * 1000).toInt())
            VideoSession.noteReady(prepared.duration.coerceAtLeast(0) / 1000.0)
            if (VideoSession.playing) player.start()
        }
        player.setOnCompletionListener {
            VideoSession.noteEnded()
        }
        player.setOnErrorListener { _, _, _ ->
            VideoSession.noteError("The video could not be played")
            true
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        VideoSession.addListener(onChange)
        apply()
    }

    override fun onDetachedFromWindow() {
        VideoSession.removeListener(onChange)
        player.stopPlayback()
        mediaPlayer = null
        boundUri = null
        super.onDetachedFromWindow()
    }

    private fun apply() {
        if (applying) return
        applying = true
        try {
            val next = VideoSession.uri
            if (next != boundUri) {
                boundUri = next
                mediaPlayer = null
                if (next == null) player.stopPlayback()
                else player.setVideoURI(Uri.parse(next))
                return
            }
            val prepared = mediaPlayer ?: return
            prepared.isLooping = VideoSession.loop
            applyVolume(prepared)
            applyRate(prepared)
            val target = (VideoSession.currentTime * 1000).toInt()
            if (timeChanged(player.currentPosition, VideoSession.currentTime)) player.seekTo(target)
            if (VideoSession.playing && !player.isPlaying) player.start()
            if (!VideoSession.playing && player.isPlaying) player.pause()
        } finally {
            applying = false
        }
    }

    private fun applyVolume(prepared: MediaPlayer) {
        val level = if (VideoSession.muted) 0f else VideoSession.volume.toFloat()
        prepared.setVolume(level, level)
    }

    private fun applyRate(prepared: MediaPlayer) {
        if (Build.VERSION.SDK_INT < 23) return
        val speed = VideoSession.playbackRate.toFloat().coerceIn(0.1f, 16f)
        val params = prepared.playbackParams
        if (params.speed == speed) return
        params.speed = speed
        prepared.playbackParams = params
    }
}
