package com.filamentdev.transport

import java.net.URI
import java.nio.ByteBuffer
import java.util.UUID
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

internal const val IDENTITY_LIMIT = 64 * 1024
internal const val EVENT_LIMIT = 1024 * 1024
internal const val FRAME_LIMIT = 4 * 1024 * 1024
private const val MAX_SAFE_INTEGER = 9007199254740991L
private val TOKEN = Regex("fdt_[A-Za-z0-9_-]{43}")
private val JSON = "application/json".toMediaType()
internal typealias Fields = Map<String, Any?>

internal class Failure(val reason: String = "denied") : Exception(reason)

internal fun ensure(ok: Boolean, reason: String = "denied") {
  if (!ok) throw Failure(reason)
}

internal fun identifier(value: String, limit: Int = 256): String {
  ensure(value.length in 1..limit && value.none {
    it.isWhitespace() || it < ' ' || it == '\u007f' || it == '\u0085' || it == '\ufeff'
  })
  return value
}

internal fun Fields.string(key: String) = this[key] as? String ?: throw Failure()
private fun JSONObject.string(key: String) = opt(key) as? String ?: throw Failure()

internal fun ByteArray.utf8(): String = Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(this)).toString()

// The claim decoder is the only destination for device tokens.
internal fun publicText(text: String): String {
  ensure(!TOKEN.containsMatchIn(text))
  return text
}

private fun header(value: String, limit: Int): String {
  ensure(value.length in 1..limit && value.all { it in '!'..'~' })
  return value
}

internal class PairTarget(fields: Fields) {
  val origin: HttpUrl
  val fingerprint = fields.string("fingerprint").replace(":", "").replace(" ", "").lowercase()
  val body: String

  init {
    val raw = fields.string("origin")
    ensure(raw.length <= 2048 && raw.startsWith("https://") && raw.none { it in "%\\@" || it.isWhitespace() })
    val uri = URI(raw)
    ensure(uri.host != null && uri.rawAuthority?.endsWith(":") == false && uri.path in listOf("", "/"))
    ensure(uri.rawQuery == null && uri.rawFragment == null && uri.userInfo == null)
    origin = raw.toHttpUrl()
    ensure(origin.port in 1..65535 && origin.isHttps)
    val code = fields.string("code").replace("-", "").replace(" ", "")
    val name = fields.string("name")
    ensure(fingerprint.matches(Regex("[a-f0-9]{64}")) && code.matches(Regex("[A-Za-z0-9]{8}")))
    ensure(name.isNotBlank() && name.length <= 256 && name.toByteArray().size <= 256)
    body = JSONObject().put("code", code.uppercase()).put("name", name).toString()
  }
}

internal class Credential(
  val handle: String,
  val machineId: String,
  val deviceId: String,
  val origin: HttpUrl,
  val spki: String,
  private val token: String
) {
  fun descriptor() = mapOf("handle" to handle, "machineId" to machineId, "deviceId" to deviceId)

  fun stored() = JSONObject(descriptor()).put("origin", origin.toString()).put("spki", spki).put("token", token)

  fun verify(info: JSONObject) {
    ensure(info.string("who") == "device" && info.isNull("token"))
    ensure(remoteId(info, machineId) == deviceId)
  }

  fun builder(url: HttpUrl): Request.Builder {
    ensure(url.isHttps && url.host == origin.host && url.port == origin.port)
    ensure(url.username.isEmpty() && url.password.isEmpty() && url.fragment == null)
    return Request.Builder().url(url).header("Authorization", "Bearer $token")
  }

  fun request(fields: Fields): Request {
    val operation = fields.string("method")
    val turn = operation == "guardedTurn" || operation == "cardTurn"
    val recall = operation == "recallSteer"
    val guarded = turn || recall || operation == "writerPost" || operation == "writerPatch"
    val method = if (recall) "DELETE" else if (operation == "writerPatch") "PATCH" else if (guarded) "POST" else operation
    ensure(method in listOf("GET", "POST", "PUT", "PATCH", "DELETE"))
    val path = fields.string("path")
    ensure(path.length <= 65536 && path.startsWith("/api/") && path.none { it in "#\\" || it < ' ' || it == '\u007f' })
    val route = path.substringBefore('?')
    val decoded = URI(route).path
    val lower = decoded.lowercase()
    ensure(decoded.none { it in "%\\?#\ufffd" || it < ' ' || it == '\u007f' })
    ensure("//" !in decoded && "/remote/claim" !in lower)
    ensure(decoded.split('/').none { it == "." || it == ".." })
    if (lower.startsWith("/api/remote/")) ensure(route == "/api/remote/me" || route == "/api/remote/sign-out")
    val request = builder(origin.resolve(path) ?: throw Failure())
    if (fields["tab"] != null) request.header("x-filament-tab", header(fields.string("tab"), 80))
    if (guarded) {
      ensure(fields["tab"] != null && fields["take"] == null && fields["body"] != null)
      val allowed = if (turn) "/api/sessions/[^/]+/turns"
        else if (recall) "/api/runs/[^/]+/steer/s[0-9]+-[a-z0-9]{1,10}"
        else if (operation == "writerPatch") "/api/sessions/[^/]+/settings"
        else "/api/(runs/[^/]+/steer|sessions/[^/]+/(asks/[^/]+/answer|archive|detach|child|fork|switch|btw|rewind|rewind/undo|move|move/back|compact|compactions/[1-9][0-9]*/undo|subagents/[^/]+/(message|stop|follow-up|send|apply|detach)))"
      ensure(path == route && decoded.matches(Regex(allowed)))
      request.header("x-filament-writer", "held")
      if (operation == "cardTurn") {
        val answer = JSONObject(fields.string("body"))
        ensure(answer.opt("allow") is Boolean && answer.opt("commands") == false)
        ensure(answer.string("card").isNotBlank() && answer.string("sendId").isNotBlank())
      }
      if (operation == "guardedTurn") request.header("x-filament-asks", "none")
    }
    if (fields["take"] != null) {
      ensure(fields["tab"] != null && method != "GET")
      request.header("x-filament-take", header(fields.string("take"), 200))
    }
    val body = if (fields["body"] != null) {
      ensure(method != "GET")
      val text = fields.string("body")
      ensure(text.length <= FRAME_LIMIT, "overflow")
      val data = text.toByteArray()
      ensure(data.size <= FRAME_LIMIT, "overflow")
      data.toRequestBody(JSON)
    } else if (method == "POST" || method == "PUT" || method == "PATCH") {
      ByteArray(0).toRequestBody()
    } else null
    return request.method(method, body).build()
  }

  fun stream(fields: Fields): Request {
    if (fields.string("kind") == "runs") return builder(origin.newBuilder().encodedPath("/api/runs/socket").build()).build()
    if (fields.string("kind") == "terminal") {
      val id = fields.string("terminal")
      ensure(Regex("t[a-z0-9]{1,63}").matches(id))
      return builder(origin.newBuilder().encodedPath("/api/terminal/$id/stream").build()).build()
    }
    ensure(fields.string("kind") == "events")
    val url = origin.newBuilder().encodedPath("/api/events")
      .addQueryParameter("tab", header(fields.string("tab"), 80))
    fields["only"]?.let {
      val topics = it as? List<*> ?: throw Failure()
      ensure(topics.size <= 256)
      url.addQueryParameter("only", topics.joinToString(",") { topic ->
        ensure(topic is String && ',' !in topic)
        identifier(topic as String, 64)
      })
    }
    return builder(url.build()).header("Accept", "text/event-stream").build()
  }

  companion object {
    fun restore(data: JSONObject) = Credential(
      data.string("handle"), data.string("machineId"), data.string("deviceId"),
      data.string("origin").toHttpUrl(), data.string("spki"), data.string("token")
    )

    private fun remoteId(info: JSONObject, machineId: String): String {
      ensure(info.getJSONObject("machine").string("id").lowercase() == machineId)
      val device = info.getJSONObject("device")
      ensure(device.string("scope") in listOf("full", "view"))
      return identifier(publicText(device.string("id")))
    }

    fun claim(info: JSONObject, machineId: String, origin: HttpUrl, key: String): Credential {
      val token = info.string("token")
      ensure(TOKEN.matches(token))
      return Credential(UUID.randomUUID().toString(), machineId, remoteId(info, machineId), origin, key, token)
    }
  }
}

internal fun discovery(info: JSONObject): String {
  fun version(key: String): Long {
    if (!info.has(key)) return 1
    val number = info.opt(key) as? Number ?: throw Failure()
    val value = number.toLong()
    ensure(value in 1..MAX_SAFE_INTEGER && value.toDouble() == number.toDouble())
    return value
  }
  version("protocol")
  ensure(version("protocolLowest") == 1L)
  return identifier(publicText(info.string("id"))).lowercase()
}

private fun browserInput(fields: Map<*, *>): JSONObject {
  val result = JSONObject()
  fun text(name: String, limit: Int): String {
    val value = fields[name] as? String ?: throw Failure()
    ensure(value.length in 1..limit)
    result.put(name, value)
    return value
  }
  fun number(name: String, range: IntRange) {
    val n = (fields[name] as? Number)?.toDouble() ?: throw Failure()
    ensure(n.toInt() in range && n.toInt().toDouble() == n)
    result.put(name, n.toInt())
  }
  when (text("kind", 5)) {
    "text" -> text("text", 10000)
    "key" -> {
      ensure(text("type", 8) in listOf("keyDown", "keyUp"))
      text("key", 32)
      text("code", 32)
      number("windowsVirtualKeyCode", 0..255)
      if (fields["text"] != null) text("text", 4)
    }
    "mouse" -> {
      ensure(text("type", 16) in listOf("mousePressed", "mouseReleased", "mouseWheel"))
      ensure(text("button", 4) in listOf("left", "none"))
      number("x", 0..4096)
      number("y", 0..4096)
      number("buttons", 0..1)
      number("clickCount", 0..1)
      for (name in listOf("deltaX", "deltaY")) if (fields[name] != null) number(name, -10000..10000)
    }
    else -> throw Failure()
  }
  return result
}

internal fun follow(fields: Fields): String {
  val op = fields.string("op")
  val frame = JSONObject().put("op", op).put("key", identifier(fields.string("key"), 64))
  ensure((op == "cast" || fields["chain"] == null) && (op == "input" || fields["input"] == null))
  when (op) {
    "cast", "input" -> {
      ensure(listOf("run", "since", "words").all { fields[it] == null })
      if (op == "cast") frame.put("chain", identifier(fields.string("chain"), 100))
      else frame.put("input", browserInput(fields["input"] as? Map<*, *> ?: throw Failure()))
    }
    "stop" -> ensure(listOf("run", "since", "words").all { fields[it] == null })
    "follow" -> {
      val cursor = (fields["since"] as? Number)?.toDouble() ?: throw Failure()
      ensure(cursor >= 0 && cursor < MAX_SAFE_INTEGER && cursor.toLong().toDouble() == cursor)
      frame.put("run", identifier(fields.string("run"))).put("since", cursor.toLong())
        .put("words", fields["words"] as? Boolean ?: throw Failure())
    }
    else -> throw Failure()
  }
  return frame.toString().also { ensure(it.toByteArray().size < 65536, "overflow") }
}
