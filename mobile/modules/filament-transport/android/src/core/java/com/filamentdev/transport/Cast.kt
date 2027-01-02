package com.filamentdev.transport

import okio.ByteString.Companion.decodeBase64
import org.json.JSONException
import org.json.JSONObject

/**
 * One frame of a chat's browser as its machine casts it: the page whole, as a JPEG, or the next piece of its video
 * (H.264, its pieces apart as Annex B has them). `width` and `height`: the page's own size. `key`: it stands by itself.
 */
internal class CastFrame(val tab: String, val seq: Int, val width: Double, val height: Double, val film: Boolean, val key: Boolean, val data: ByteArray) {
  companion object {
    fun of(text: String): CastFrame? = try {
      val frame = JSONObject(text).getJSONObject("frame")
      val film = frame.optString("way") == "video"
      frame.getString("data").decodeBase64()?.let {
        CastFrame(frame.getString("tab"), frame.optInt("seq"), frame.optDouble("width", 0.0), frame.optDouble("height", 0.0), film, !film || frame.optBoolean("key"), it.toByteArray())
      }
    } catch (_: JSONException) {
      null
    }
  }
}

/**
 * Where the frames that come on the phone's lines go: to what shows that cast, and never through the app's JavaScript.
 * Which cast one is of is the key it was asked for by.
 */
internal class Casts {
  private val shows = HashMap<String, (CastFrame) -> Unit>()
  /** What came before its view did, from the last frame that stands by itself: a page at rest sends no other. */
  private var early: Pair<String, List<CastFrame>>? = null
  private val over = ArrayDeque<String>()

  /** `to` is given each frame of that cast, in their order. It is called with the door shut: it hands them on and holds nothing. */
  @Synchronized fun show(key: String, to: (CastFrame) -> Unit) {
    shows[key] = to
    early?.takeIf { it.first == key }?.let { (_, kept) ->
      early = null
      kept.forEach(to)
    }
  }

  @Synchronized fun leave(key: String) {
    shows.remove(key)
    if (early?.first == key) early = null
    over.addLast(key)
    if (over.size > 16) over.removeFirst()
  }

  /** Whether the message was a frame, and is dealt with. */
  fun take(text: String): Boolean {
    val key = keyOf(text) ?: return false
    val frame = CastFrame.of(text) ?: return true
    synchronized(this) {
      val to = shows[key]
      if (to != null) to(frame)
      else if (key !in over) {
        val kept = early?.takeIf { it.first == key && !frame.key }?.second.orEmpty()
        if (frame.key || kept.isNotEmpty() && kept.size < MOST) early = key to kept + frame
      }
    }
    return true
  }

  companion object {
    /** Those of this phone. */
    val shared = Casts()
    /** The most that is kept of a cast nothing shows yet. */
    private const val MOST = 60
    private val HEAD = Regex("""^\{"key":"([^"]+)","frame":\{""")

    /** The key of a message that is a frame: as run-socket.js writes one, and nothing else. */
    fun keyOf(text: String): String? = HEAD.find(text.take(120))?.groupValues?.get(1)
  }
}

/** What a video's decoder is begun by: how it was made, out of a piece that says so. */
internal class Film private constructor(val sps: ByteArray, val pps: ByteArray) {
  override fun equals(other: Any?) = other is Film && sps.contentEquals(other.sps) && pps.contentEquals(other.pps)
  override fun hashCode() = sps.contentHashCode() * 31 + pps.contentHashCode()

  companion object {
    fun of(data: ByteArray): Film? {
      val units = units(data)
      fun first(kind: Int) = units.firstOrNull { it[0].toInt() and 31 == kind }?.let { byteArrayOf(0, 0, 0, 1) + it }
      return Film(first(7) ?: return null, first(8) ?: return null)
    }

    /** The units of a piece, without what parts them. */
    fun units(data: ByteArray): List<ByteArray> = buildList {
      var from = -1
      fun end(to: Int) {
        if (from < 0) return
        // A zero before a start belongs to it: no unit ends with one.
        var last = to
        while (last > from && data[last - 1].toInt() == 0) last--
        if (last > from) add(data.copyOfRange(from, last))
      }
      var at = 0
      while (at + 2 < data.size) {
        val third = data[at + 2].toInt()
        if (third != 0 && third != 1) at += 3
        else if (third == 1 && data[at].toInt() == 0 && data[at + 1].toInt() == 0) {
          end(at)
          at += 3
          from = at
        } else at++
      }
      end(data.size)
    }
  }
}
