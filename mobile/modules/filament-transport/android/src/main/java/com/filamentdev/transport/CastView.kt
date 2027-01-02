package com.filamentdev.transport

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaFormat
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import android.view.TextureView
import android.widget.ImageView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.nio.ByteBuffer

/** The most one piece of a video takes. */
private const val PIECE_MOST = 4 * 1024 * 1024
/** How long the number of the piece drawn last rests before it is said. */
private const val SEEN_MS = 60L

/**
 * A chat's browser as its machine casts it, drawn edge to edge: what shows it has the page's shape. Of a video each piece
 * builds on the one before: where one is lost, or the phone decodes none, it says so and the cast is asked for anew.
 */
@SuppressLint("ViewConstructor")
class CastView(context: Context, appContext: AppContext) : ExpoView(context, appContext), TextureView.SurfaceTextureListener {
  private val onShown by EventDispatcher()
  private val onSeen by EventDispatcher()
  private val onLost by EventDispatcher()
  private val film = TextureView(context).also { it.isOpaque = false; it.surfaceTextureListener = this }
  private val picture = ImageView(context).also { it.scaleType = ImageView.ScaleType.FIT_XY }
  /** Makes the frames ready, one after another. */
  private val work = HandlerThread("filament cast").apply { start() }
  private val maker = Handler(work.looper)
  private var key = ""
  private var surface: Surface? = null
  private var drawn: Triple<String, Double, Double>? = null
  /** The last piece that was drawn, and whether its number is about to be said. */
  private var drew = 0
  private var telling = false

  init {
    addView(film)
    addView(picture)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    for (one in listOf(film, picture)) {
      one.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
      one.layout(0, 0, width, height)
    }
  }

  fun show(next: String) {
    if (next == key) return
    if (key.isNotEmpty()) Casts.shared.leave(key)
    key = next
    begin()
  }

  /** What comes before there is anything to draw on waits with the casts. */
  private fun begin() {
    val cast = key
    if (cast.isNotEmpty() && surface != null) Casts.shared.show(cast) { frame -> maker.post { if (frame.film) decode(frame) else look(frame) } }
  }

  fun end() {
    if (key.isNotEmpty()) Casts.shared.leave(key)
    key = ""
    maker.post { stop() }
    work.quitSafely()
  }

  override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
    val fresh = Surface(texture)
    surface = fresh
    maker.post {
      on = fresh
      if (missed) lose("cut")
      missed = false
    }
    begin()
  }
  override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) = Unit
  override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit
  override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
    val was = surface
    surface = null
    // The decoder draws on it up to its own end.
    val waits = maker.post {
      on = null
      if (codec != null) missed = true
      stop()
      was?.release()
      texture.release()
    }
    if (!waits) was?.release()
    return !waits
  }

  // On the maker's thread from here.

  private var on: Surface? = null
  /** A video went on while there was nothing to draw it on. */
  private var missed = false
  private var codec: MediaCodec? = null
  private var made: Film? = null
  /** What waits for the decoder, and the places it has for it. */
  private val waiting = ArrayDeque<CastFrame>()
  private val places = ArrayDeque<Int>()
  /** What is in the decoder, by when it stands in the video. */
  private val inside = HashMap<Long, CastFrame>()
  private var at = 0L
  /** It was said that the video is lost: what comes of it is left out up to a piece that stands by itself. */
  private var lost = true
  /** The phone could not show the video, and none of it was shown since. */
  private var failed = false

  private fun look(frame: CastFrame) {
    val image = BitmapFactory.decodeByteArray(frame.data, 0, frame.data.size) ?: return
    post { draw(frame, image) }
  }

  private fun decode(frame: CastFrame) {
    if (on == null) {
      missed = true
      return
    }
    if (frame.key) Film.of(frame.data)?.let {
      lost = false
      if (codec == null || it != made) start(it, frame)
    }
    if (lost || codec == null) return
    waiting.addLast(frame)
    feed()
  }

  private fun start(its: Film, frame: CastFrame) {
    stop()
    try {
      val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, frame.width.toInt().coerceAtLeast(16), frame.height.toInt().coerceAtLeast(16))
      format.setByteBuffer("csd-0", ByteBuffer.wrap(its.sps))
      format.setByteBuffer("csd-1", ByteBuffer.wrap(its.pps))
      format.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, PIECE_MOST)
      if (Build.VERSION.SDK_INT >= 30) format.setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
      codec = MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_VIDEO_AVC).also {
        it.setCallback(Ready(), maker)
        it.configure(format, on, null, 0)
        it.start()
      }
      made = its
    } catch (_: Exception) {
      // It has none for such a video, or another app holds them all.
      breaks()
    }
  }

  private fun feed() {
    val codec = codec ?: return
    try {
      while (places.isNotEmpty() && waiting.isNotEmpty()) {
        val frame = waiting.removeFirst()
        val place = places.removeFirst()
        codec.getInputBuffer(place)!!.put(frame.data)
        inside[++at] = frame
        codec.queueInputBuffer(place, 0, frame.data.size, at, if (frame.key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
      }
    } catch (_: RuntimeException) {
      breaks()
    }
  }

  private inner class Ready : MediaCodec.Callback() {
    override fun onInputBufferAvailable(codec: MediaCodec, index: Int) {
      if (codec !== this@CastView.codec) return
      places.addLast(index)
      feed()
    }
    override fun onOutputBufferAvailable(codec: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
      if (codec !== this@CastView.codec) return
      try { codec.releaseOutputBuffer(index, true) } catch (_: IllegalStateException) { return breaks() }
      failed = false
      val frame = inside[info.presentationTimeUs] ?: return
      inside.keys.removeAll { it <= info.presentationTimeUs }
      post { draw(frame, null) }
    }
    override fun onError(codec: MediaCodec, e: MediaCodec.CodecException) {
      if (codec !== this@CastView.codec) return
      // The phone takes its decoder away while the app is out of sight.
      if (e.errorCode == MediaCodec.CodecException.ERROR_RECLAIMED) lose("cut") else breaks()
    }
    override fun onOutputFormatChanged(codec: MediaCodec, format: MediaFormat) = Unit
  }

  private fun breaks() {
    lose(if (failed) "broke" else "cut")
    failed = true
  }
  private fun lose(why: String) {
    stop()
    if (!lost) post { onLost(mapOf("why" to why)) }
    lost = true
  }
  private fun stop() {
    codec?.release()
    codec = null
    made = null
    waiting.clear()
    places.clear()
    inside.clear()
  }

  // On the main thread again.

  /** `image`: null for a piece of a video, which is drawn already. */
  private fun draw(frame: CastFrame, image: Bitmap?) {
    if (key.isEmpty()) return
    picture.setImageBitmap(image)
    val now = Triple(frame.tab, frame.width, frame.height)
    if (drawn != now) {
      drawn = now
      onShown(mapOf("tab" to frame.tab, "width" to frame.width, "height" to frame.height))
    }
    if (image != null) return
    drew = frame.seq
    if (telling) return
    telling = true
    postDelayed({
      telling = false
      onSeen(mapOf("seq" to drew))
    }, SEEN_MS)
  }
}
