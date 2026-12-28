package com.filamentdev.transport

import java.io.IOException
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** Why something did not happen: `reason` is what the app goes by, the message is for a log. */
internal class Fault(val reason: String, message: String, cause: Throwable? = null) : Exception(message, cause)

/** Where a machine answers, whole: https, a host and a port. */
internal fun originOf(text: String): HttpUrl {
  val url = text.toHttpUrlOrNull()
  if (url == null || !url.isHttps || url.username != "" || url.password != "" || url != url.newBuilder("/")?.build()) throw Fault("invalid", "That is no machine's address")
  return url
}

/** A name on the person's tailnet: an authority vouches for its certificate, and it is checked as any site's. */
internal val HttpUrl.vouched get() = host.endsWith(".ts.net")

/** A machine this phone is paired with. `sealed` is its device token, as only this phone opens it. */
internal data class Machine(
  val id: String,
  val device: String,
  val scope: String,
  val name: String,
  val origins: List<String>,
  val pin: Pin?,
  val sealed: String,
) {
  /** What a sealed token is of: moved to another machine's row, it opens no more. */
  val about get() = "$id $device".toByteArray()
}

/** Where the machines are written down. */
internal interface Shelf {
  fun read(): ByteArray?
  fun write(bytes: ByteArray)
}

/** The phone's own key, which leaves its hardware never. */
internal interface Seal {
  fun close(words: ByteArray, about: ByteArray): ByteArray
  fun open(sealed: ByteArray, about: ByteArray): ByteArray
}

/**
 * The machines this phone is paired with. Their tokens alone are sealed, so where the phone lost its key — its owner
 * moved to another, or the system dropped it — the machines are still named, each to be paired again, and a new pairing
 * can be written beside them.
 */
internal class Book(private val shelf: Shelf, private val seal: Seal) {
  private val rows by lazy { read().associateByTo(LinkedHashMap()) { it.id } }
  private val tokens = HashMap<String, String>()

  @Synchronized fun all() = rows.values.toList()

  @Synchronized fun get(id: String) = rows[id] ?: throw Fault("unknown", "This phone is not paired with that machine")

  /** Null where the phone cannot open it now: it is asked again each time, as a key can be out of reach for a moment. */
  @Synchronized fun token(machine: Machine): String? = tokens[machine.sealed] ?: try {
    val sealed = machine.sealed.decodeBase64() ?: throw Fault("locked", "No token")
    String(seal.open(sealed.toByteArray(), machine.about)).also { tokens[machine.sealed] = it }
  } catch (_: Exception) {
    null
  }

  fun seal(machine: Machine, token: String) = machine.copy(sealed = seal.close(token.toByteArray(), machine.about).toByteString().base64())

  @Synchronized fun put(machine: Machine) = write(rows + (machine.id to machine))

  @Synchronized fun change(id: String, how: (Machine) -> Machine) = how(get(id)).also(::put)

  @Synchronized fun drop(id: String) = write(rows - id)

  /** A certificate's key, where a machine with it showed one. */
  @Synchronized fun known(pin: Pin) = rows.values.firstNotNullOfOrNull { it.pin?.takeIf { its -> its.cert == pin.cert && its.key != null } } ?: pin

  /** A machine's key, seen as its certificate was: from now on the key is who it is. One that cannot be written down now is told again. */
  @Synchronized fun learn(pin: Pin) {
    val machine = rows.values.firstOrNull { it.pin == Pin(pin.cert, null) } ?: return
    try { put(machine.copy(pin = pin)) } catch (_: Fault) {}
  }

  private fun write(next: Map<String, Machine>) {
    val said = JSONArray(next.values.map { m ->
      JSONObject().put("id", m.id).put("device", m.device).put("scope", m.scope).put("name", m.name)
        .put("origins", JSONArray(m.origins)).put("cert", m.pin?.cert).put("key", m.pin?.key).put("sealed", m.sealed)
    })
    try { shelf.write(said.toString().toByteArray()) } catch (e: IOException) { throw Fault("unsaved", "The phone could not write its machines down", e) }
    rows.clear()
    rows.putAll(next)
  }

  private fun read(): List<Machine> {
    val said = try { shelf.read() } catch (e: IOException) { throw Fault("locked", "The phone cannot read its machines", e) } ?: return emptyList()
    return try {
      val list = JSONArray(String(said))
      List(list.length()) {
        val m = list.getJSONObject(it)
        val origins = m.getJSONArray("origins")
        Machine(
          m.getString("id"), m.getString("device"), m.getString("scope"), m.getString("name"), List(origins.length(), origins::getString),
          if (m.has("cert")) Pin(m.getString("cert"), if (m.has("key")) m.getString("key") else null) else null, m.getString("sealed"),
        )
      }
    } catch (_: JSONException) {
      emptyList() // Nothing in it can be read: the machines are paired again.
    }
  }
}
