package com.filamentdev.transport

import java.net.InetSocketAddress
import java.net.Proxy
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLSocket
import okhttp3.Request
import okio.Buffer
import okio.BufferedSink
import okio.BufferedSource
import okio.ByteString.Companion.encodeUtf8
import okio.ByteString.Companion.toByteString
import okio.buffer
import okio.sink
import okio.source

internal fun readEvents(input: BufferedSource, message: (String) -> Unit) {
  val line = Buffer()
  val event = Buffer()
  var skipLF = false
  while (!input.exhausted()) {
    val byte = input.readByte().toInt()
    val continuation = skipLF && byte == 10
    skipLF = byte == 13
    if (continuation) continue
    if (byte != 13 && byte != 10) {
      ensure(line.size + event.size < EVENT_LIMIT + 6L, "overflow")
      line.writeByte(byte)
    } else if (line.exhausted()) {
      if (!event.exhausted()) message(event.readByteArray().utf8())
    } else {
      if (line.size >= 5 && line.readUtf8(5) == "data:") {
        if (!line.exhausted() && line[0].toInt() == 32) line.skip(1)
        if (!event.exhausted()) event.writeByte(10)
        ensure(event.size + line.size <= EVENT_LIMIT, "overflow")
        event.writeAll(line)
      }
      line.clear()
    }
  }
}

// OkHttp 4 delivers an already-buffered WebSocket message. Limit each declared length
// before reading the payload, including continuations and interleaved control frames.
internal fun readFrames(input: BufferedSource, pong: (ByteArray) -> Unit, message: (String) -> Unit) {
  val body = Buffer()
  var fragmented = false
  while (true) {
    val first = input.readByte().toInt() and 255
    val last = first and 128 != 0
    val opcode = first and 15
    val size = input.readByte().toInt()
    ensure(first and 112 == 0 && size >= 0)
    val length = when (size) {
      126 -> (input.readShort().toLong() and 65535L).also { ensure(it >= 126) }
      127 -> input.readLong().also { ensure(it >= 65536) }
      else -> size.toLong()
    }
    if (opcode >= 8) {
      ensure(last && length <= 125)
      val bytes = input.readByteArray(length)
      when (opcode) {
        8 -> {
          ensure(length != 1L)
          if (length >= 2 && bytes[0].toInt() == 3 && bytes[1].toInt() and 255 == 241) throw Failure("overflow")
          return
        }
        9 -> pong(bytes)
        10 -> Unit
        else -> throw Failure()
      }
    } else {
      ensure(opcode == if (fragmented) 0 else 1)
      ensure(length <= FRAME_LIMIT - body.size, "overflow")
      input.readFully(body, length)
      fragmented = !last
      if (last) message(body.readByteArray().utf8())
    }
  }
}

internal class RunSocket {
  private val random = SecureRandom()
  private lateinit var output: BufferedSink

  fun listen(
    pin: Pinned,
    request: Request,
    bind: (() -> Unit) -> Unit,
    opened: (((String) -> Unit)?) -> Unit,
    message: (String) -> Unit
  ) {
    val url = request.url
    val terminal = Regex("/api/terminal/t[a-z0-9]{1,63}/stream").matches(url.encodedPath)
    ensure(url.isHttps && url.query == null && (terminal || url.encodedPath == "/api/runs/socket"))
    val address = LanDns.lookup(url.host).first()
    Socket(Proxy.NO_PROXY).use { raw ->
      bind(raw::close)
      raw.connect(InetSocketAddress(address, url.port), 10000)
      val tls = pin.factory.createSocket(raw, url.host, url.port, true) as SSLSocket
      tls.use {
        tls.soTimeout = 15000
        tls.enabledProtocols = tls.supportedProtocols.filter { it == "TLSv1.2" || it == "TLSv1.3" }.toTypedArray()
        tls.startHandshake()
        ensure(pin.spki.isNotEmpty() && pin.client(true).hostnameVerifier.verify(url.host, tls.session), "trust")
        val input = tls.source().buffer()
        output = tls.sink().buffer()
        output.timeout().timeout(10, TimeUnit.SECONDS)
        upgrade(request, input)
        tls.soTimeout = if (terminal) 0 else 90000
        if (terminal) opened(null) else opened { text -> write(1, text.toByteArray()) }
        readFrames(input, { bytes -> write(10, bytes) }, message)
      }
    }
  }

  private fun upgrade(request: Request, input: BufferedSource) {
    val key = ByteArray(16).also(random::nextBytes).toByteString().base64()
    val host = request.url.toString().removePrefix("https://").substringBefore('/')
    val auth = request.header("Authorization") ?: throw Failure()
    output.writeUtf8("GET ${request.url.encodedPath} HTTP/1.1\r\nHost: $host\r\n")
      .writeUtf8("Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n")
      .writeUtf8("Sec-WebSocket-Key: $key\r\nAuthorization: $auth\r\n\r\n").flush()
    var remaining = 16384L
    fun line(): String {
      val end = input.indexOf(10.toByte(), 0, remaining)
      ensure(end >= 0, "overflow")
      remaining -= end + 1
      val raw = input.readUtf8(end + 1)
      ensure(raw.endsWith("\r\n"))
      return raw.dropLast(2)
    }
    ensure(line().startsWith("HTTP/1.1 101 "))
    val headers = mutableMapOf<String, String>()
    while (true) {
      val field = line()
      if (field.isEmpty()) break
      val name = field.substringBefore(':').lowercase()
      ensure(':' in field && name !in headers)
      headers[name] = field.substringAfter(':').trim()
    }
    val accept = (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encodeUtf8().sha1().base64()
    ensure(headers["sec-websocket-accept"] == accept)
    ensure(headers["upgrade"].equals("websocket", true) && headers["connection"].equals("upgrade", true))
    ensure("sec-websocket-extensions" !in headers && "sec-websocket-protocol" !in headers)
  }

  @Synchronized
  private fun write(opcode: Int, bytes: ByteArray) {
    ensure(bytes.size < 65536, "overflow")
    val mask = ByteArray(4).also(random::nextBytes)
    output.writeByte(128 or opcode)
    if (bytes.size < 126) output.writeByte(128 or bytes.size)
    else output.writeByte(128 or 126).writeShort(bytes.size)
    output.write(mask)
    for (i in bytes.indices) output.writeByte(bytes[i].toInt() xor mask[i % 4].toInt())
    output.flush()
  }
}
