package com.filamentdev.transport

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import java.io.File
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.HttpUrl.Companion.toHttpUrl
import okio.Buffer
import org.json.JSONObject

// Library instrumentation has its own application ID, no-backup directory and Keystore.
class TransportChecks : Instrumentation() {
  private lateinit var fixture: Bundle
  private var stage = "setup"

  override fun onCreate(arguments: Bundle) {
    super.onCreate(arguments)
    fixture = arguments
    start()
  }

  override fun onStart() {
    val result = Bundle()
    val status = try {
      check(targetContext.packageName == "com.filamentdev.transport.test")
      val origin = checkNotNull(fixture.getString("origin"))
      check(Regex("https://127[.]0[.]0[.]1:[0-9]{1,5}").matches(origin))
      val target = mapOf(
        "origin" to origin, "code" to "TESTAPP2", "name" to "Emulator",
        "fingerprint" to checkNotNull(fixture.getString("fingerprint"))
      )
      runBlocking {
        withTimeout(90000) {
          stage = "validation"
          validation(target)
          exercise(target, checkNotNull(fixture.getString("spki")).replace(":", "").lowercase())
        }
      }
      result.putString(REPORT_KEY_STREAMRESULT, "FILAMENT_TRANSPORT_OK")
      Activity.RESULT_OK
    } catch (error: Throwable) {
      // Do not print exception messages, wire content or instrumentation arguments.
      val why = (error as? Failure)?.reason ?: error.javaClass.simpleName
      result.putString(REPORT_KEY_STREAMRESULT, "FILAMENT_TRANSPORT_FAILED $stage $why")
      Activity.RESULT_CANCELED
    }
    finish(status, result)
  }

  private suspend fun rejected(reason: String = "denied", block: suspend () -> Unit) {
    try {
      block()
    } catch (error: Exception) {
      check(error.failure().reason == reason)
      return
    }
    error("Unexpected success")
  }

  private suspend fun validation(target: Map<String, String>) {
    for (url in listOf("http://localhost", "https://user@host", "https://host/path",
      "https://host?x", "https://host#x", "https://host:0", "https://host:65536", "https://host:")) {
      rejected { PairTarget(target + ("origin" to url)) }
    }
    for (bad in listOf(0, true, "1", JSONObject.NULL, 1.5)) {
      rejected { discovery(JSONObject().put("id", "pc").put("protocol", bad)) }
    }
    check(discovery(JSONObject().put("id", "PC")) == "pc")
    val token = "fdt_" + "A".repeat(43)
    rejected { publicText("Bearer $token") }
    val item = Credential("h", "pc", "phone", target.getValue("origin").toHttpUrl(), "", token)
    val identity = JSONObject().put("who", "device").put("machine", JSONObject().put("id", "PC"))
      .put("device", JSONObject().put("id", "phone").put("scope", "view"))
    item.verify(identity)
    rejected { item.verify(identity.put("token", token)) }
    identity.remove("token")
    rejected { item.verify(identity.put("who", "local")) }
    identity.put("who", "device")
    rejected { item.verify(identity.put("device", JSONObject().put("id", "other").put("scope", "full"))) }
    rejected { Credential.claim(identity.put("token", token), "other", item.origin, "key") }
    val write = mapOf("method" to "POST", "path" to "/api/tabs/open", "body" to """{"take":true}""")
    for (bad in listOf("//other/api", "https://other/api", "/api/remote/claim", "/api/remote/%63laim",
      "/api/x/../remote/claim", "/api/%2E%2e/x", "/api/%252e%252e", "/api/a#fragment", "/api/remote/pair")) {
      rejected { item.request(write + ("path" to bad)) }
    }
    check(item.request(write).header("x-filament-take") == null)
    val explicit = write + mapOf("tab" to "t", "take" to "chain")
    check(item.request(explicit).header("x-filament-take") == "chain")
    check(item.request(explicit).header("x-filament-tab") == "t")
    val turn = mapOf("path" to "/api/sessions/chat/turns", "method" to "guardedTurn", "tab" to "t", "body" to "{}")
    val guarded = item.request(turn)
    check(guarded.method == "POST" && guarded.header("x-filament-tab") == "t")
    check(guarded.header("x-filament-writer") == "held" && guarded.header("x-filament-asks") == "none")
    check(guarded.header("x-filament-take") == null)
    check(item.request(write).header("x-filament-writer") == null)
    val recall = turn + ("method" to "recallSteer")
    rejected { item.request(recall) }
    val drop = item.request(recall + ("path" to "/api/runs/run/steer/s1-abc"))
    check(drop.method == "DELETE" && drop.header("x-filament-writer") == "held")
    val post = turn + ("method" to "writerPost")
    for (path in listOf("/api/runs/run/steer", "/api/sessions/chat/asks/ask/answer",
      "/api/sessions/chat/archive", "/api/sessions/chat/detach", "/api/sessions/chat/child", "/api/sessions/chat/fork", "/api/sessions/chat/switch",
      "/api/sessions/chat/move", "/api/sessions/chat/move/back", "/api/sessions/chat/btw",
      "/api/sessions/chat/rewind", "/api/sessions/chat/rewind/undo",
      "/api/sessions/chat/subagents/worker/message",
      "/api/sessions/chat/subagents/worker/stop",
      "/api/sessions/chat/subagents/worker/follow-up",
      "/api/sessions/chat/subagents/worker/send",
      "/api/sessions/chat/subagents/worker/apply",
      "/api/sessions/chat/subagents/worker/detach",
      "/api/sessions/chat/compact", "/api/sessions/chat/compactions/7/undo")) {
      val held = item.request(post + ("path" to path))
      check(held.method == "POST" && held.header("x-filament-writer") == "held")
      check(held.header("x-filament-asks") == null)
    }
    val card = turn + ("method" to "cardTurn")
    rejected { item.request(card) }
    val answer = item.request(card + ("body" to """{"allow":false,"card":"call","sendId":"id","commands":false}"""))
    check(answer.method == "POST" && answer.header("x-filament-writer") == "held")
    check(answer.header("x-filament-asks") == null)
    val patch = turn + ("method" to "writerPatch")
    val settings = item.request(patch + ("path" to "/api/sessions/chat/settings"))
    check(settings.method == "PATCH" && settings.header("x-filament-writer") == "held")
    check(settings.header("x-filament-asks") == null)
    rejected { item.request(patch) }
    for (path in listOf("/api/settings", "/api/sessions/a%2Fb/settings", "/api/sessions/chat/settings?x")) {
      rejected { item.request(patch + ("path" to path)) }
    }
    rejected { item.request(post) }
    rejected { item.request(post + ("path" to "/api/sessions/chat/subagents/a%2Fb/apply")) }
    rejected { item.request(post + ("path" to "/api/sessions/chat/compactions/x/undo")) }
    rejected { item.request(post + ("path" to "/api/runs/run/steer?take=true")) }
    rejected { item.request(post + ("path" to "/api/runs/a%2Fb/steer")) }
    rejected { item.request(turn - "tab") }
    rejected { item.request(turn - "body") }
    rejected { item.request(turn + ("take" to "chat")) }
    rejected { item.request(turn + ("path" to "/api/tabs/open")) }
    rejected { item.request(turn + ("path" to "/api/Sessions/chat/Turns")) }
    rejected { item.request(turn + ("path" to "/api/sessions/a%2Fb/turns")) }
    rejected { item.request(write + ("take" to "chain")) }
    rejected { item.request(explicit + ("take" to true)) }
    rejected { item.request(explicit + ("tab" to "bad\nheader")) }
    rejected { item.request(explicit + ("method" to "GET")) }
    rejected("overflow") { item.request(write + ("body" to "x".repeat(FRAME_LIMIT + 1))) }
    rejected { item.stream(mapOf("kind" to "events", "tab" to "t", "only" to listOf("a,b"))) }
    val terminal = item.stream(mapOf("kind" to "terminal", "terminal" to "t123"))
    check(terminal.url.encodedPath == "/api/terminal/t123/stream")
    for (id in listOf("", "t", "../a", "t1?token=x", "t1\n", "t%2f", "t1#fragment"))
      rejected { item.stream(mapOf("kind" to "terminal", "terminal" to id)) }
    val follow = mapOf("op" to "follow", "key" to "k", "run" to "r", "words" to true)
    for (cursor in listOf(-1, 1.25, true, 9007199254740991L)) rejected { follow(follow + ("since" to cursor)) }
    follow(follow + ("since" to 9007199254740990L))
    follow(mapOf("op" to "cast", "key" to "k", "chain" to "chat"))
    val input = mapOf("op" to "input", "key" to "k", "input" to mapOf("kind" to "text", "text" to "hello"))
    follow(input)
    rejected { follow(input + ("op" to "stop")) }
    rejected { follow(input + ("input" to mapOf("kind" to "mouse"))) }
    rejected { follow(mapOf("op" to "input", "key" to "k")) }
    rejected { follow(mapOf("op" to "stop", "key" to "k", "words" to true)) }
    val messages = mutableListOf<String>()
    readEvents(Buffer().writeUtf8(": ping\r\ndata: café\r\ndata: next\r\n\r\n")) { messages.add(it) }
    check(messages == listOf("café\nnext"))
    rejected("overflow") { readEvents(Buffer().writeUtf8("data: ").write(ByteArray(EVENT_LIMIT + 1))) {} }
    val large = Buffer().writeByte(129).writeByte(127).writeLong(FRAME_LIMIT + 1L)
    rejected("overflow") { readFrames(large, {}, {}) }
    rejected { readFrames(Buffer().writeByte(130).writeByte(0), {}, {}) }
    val frames = Buffer().writeByte(1).writeByte(1).writeByte(195)
      .writeByte(137).writeByte(0).writeByte(128).writeByte(1).writeByte(169)
      .writeByte(136).writeByte(0)
    readFrames(frames, { messages.add("ping") }, { messages.add(it) })
    check(messages.takeLast(2) == listOf("ping", "é"))
  }

  private suspend fun exercise(target: Map<String, String>, expectedKey: String) {
    val events = Channel<Map<String, String>>(64)
    val transport = Transport(targetContext, { check(events.trySend(it).isSuccess) })
    val store = DeviceStore(targetContext)
    val sse = mapOf("kind" to "events", "tab" to "test+tab", "only" to listOf("turns"))
    val runs = mapOf("kind" to "runs")
    val me = "/api/remote/me"
    suspend fun next(id: String, type: String): Map<String, String> {
      val event = withTimeout(8000) { events.receive() }
      check(event["id"] == id && event["type"] == type)
      return event
    }
    suspend fun message(id: String) = JSONObject(next(id, "message").getValue("body"))
    suspend fun pair(): String {
      val device = transport.pair(target)
      check(device.keys == setOf("handle", "machineId", "deviceId"))
      check(device["machineId"] == "test-machine" && device["deviceId"] == "test-device")
      check(store.load().single().spki == expectedKey)
      return device.getValue("handle")
    }
    suspend fun request(handle: String, path: String, method: String = "GET"): JSONObject {
      val result = transport.request(handle, "http", mapOf("method" to method, "path" to path))
      check(result["status"] == 200)
      return JSONObject(result.string("body"))
    }

    try {
      store.update { emptyList() }
      stage = "wrong leaf"
      rejected("trust") { transport.pair(target + ("fingerprint" to "0".repeat(64))) }
      check(transport.devices().isEmpty())
      stage = "pair and reload"
      val old = pair()
      val reopened = Transport(targetContext, {})
      check(reopened.devices().single()["handle"] == old)
      reopened.shutdown()
      val stored = File(targetContext.noBackupFilesDir, "com.filamentdev.transport.devices").readBytes()
      check(!String(stored, Charsets.ISO_8859_1).contains("fdt_"))
      val handle = pair()
      check(old != handle && transport.devices().size == 1)
      rejected { request(old, me) }
      stage = "redirect and scope"
      rejected { request(handle, "/api/test/redirect") }
      request(handle, "/api/test/view", "POST")
      check(request(handle, me).getJSONObject("device").getString("scope") == "view")

      stage = "sign-out"
      transport.open(handle, "events", sse + ("only" to listOf("writers")))
      next("events", "open")
      check(message("events").getString("type") == "hello")
      transport.open(handle, "runs", runs)
      next("runs", "open")
      request(handle, "/api/remote/sign-out", "POST")
      val closed = List(2) { withTimeout(8000) { events.receive() } }
      check(closed.all { it["type"] == "closed" } && closed.map { it["id"] }.toSet() == setOf("events", "runs"))
      check(transport.devices().isEmpty())
      rejected { request(handle, me) }

      stage = "renewal"
      val fresh = pair()
      request(fresh, "/api/test/renew", "POST")
      request(fresh, me)
      stage = "events"
      transport.open(fresh, "events", sse)
      next("events", "open")
      check(message("events").getString("type") == "hello")
      check(message("events").getString("title") == "café")
      rejected { transport.open(fresh, "events", runs) }
      transport.cancel("events")
      check(next("events", "closed")["reason"] == "cancel")

      stage = "run socket"
      transport.open(fresh, "runs", runs)
      next("runs", "open")
      val frame = mapOf("op" to "follow", "key" to "k", "run" to "sample", "since" to 9, "words" to true)
      transport.send("runs", frame)
      for (type in listOf("hello", "words", "round-start", "ended")) {
        val packet = message("runs")
        check(packet.getString("key") == "k")
        val data = packet.getJSONObject("data")
        check(data.getString("type") == type)
        if (type == "words") check(data.getJSONArray("blocks").getJSONObject(0).getString("text") == "sample")
        if (type == "round-start") check(data.getInt("n") == 10)
      }
      check(message("runs").getBoolean("end"))
      transport.send("runs", mapOf("op" to "stop", "key" to "k"))
      transport.cancel("runs")
      check(next("runs", "closed")["reason"] == "cancel")
      rejected { transport.send("runs", frame) }

      stage = "replacement"
      request(fresh, "/api/test/replace", "POST")
      rejected("trust") { request(fresh, me) }
      for (spec in listOf(sse, runs)) {
        rejected("trust") { transport.open(fresh, "blocked", spec) }
        check(next("blocked", "closed")["reason"] == "trust")
      }
      transport.forget(fresh)
      check(transport.devices().isEmpty())
    } finally {
      transport.shutdown()
      store.update { emptyList() }
    }
  }
}
