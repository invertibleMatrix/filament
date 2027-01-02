package com.filamentdev.transport

import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.cert.CertificateException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLPeerUnverifiedException
import javax.net.ssl.X509TrustManager
import okhttp3.Call
import okhttp3.Callback
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.EventListener
import okhttp3.Headers.Companion.toHeaders
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.Buffer
import okio.BufferedSink
import okio.ByteString.Companion.encodeUtf8
import okio.ByteString.Companion.toByteString
import okio.sink
import org.json.JSONObject

/** The most text a reply may hand the app. What is larger is asked for as a file. */
private const val TEXT_MOST = 32L * 1024 * 1024
/** The most a machine may say of itself, which anyone at an address is asked. */
private const val WHO_MOST = 64L * 1024
/** The most connections the pool keeps. */
private const val KEPT = 8
/** How often a socket is asked whether its machine is still there: one that slept, or a network that went, says no end. */
private const val PING_S = 20L
/** Kept for less than the 65 s a Filament keeps one, so that none is taken as it goes. */
private const val KEPT_S = 55L
private const val CONNECT_S = 8L
private const val UPGRADE_S = 12L
private const val PAIR_MS = 20_000L
/** What the name of a port here ends with that leads to where a machine shows what its agents made. */
private const val PAGES = " pages"

/** Where a machine is met for the first time: `print` is its certificate's, which an address on the tailnet does without. */
internal data class Target(val origin: String, val print: String?)
/**
 * `carries`: each name in here stands in `body` for its file's bytes in base64. `limit`: how long it may take, in
 * milliseconds; 0 for as long as it does. `file`: its answer is kept in a file. `head`: a good answer is its head alone.
 */
internal data class Ask(
  val origin: String, val method: String, val path: String, val headers: Map<String, String> = emptyMap(),
  val body: String? = null, val carries: Map<String, File> = emptyMap(), val limit: Long = 30_000, val file: Boolean = false, val head: Boolean = false,
)
internal data class Reply(val status: Int, val headers: Map<String, String>, val body: String, val file: File? = null)
/** A pairing's end: the machine, or the refusal in the machine's own words. */
internal data class Paired(val machine: Machine?, val refused: Reply?)
/** Where a page is shown from; `url` null where the machine gave it no address, and answered with `status`. */
internal data class Shown(val url: HttpUrl?, val status: Int)

/** Whether a request may have been heard: from its first byte on. One tried again over a new connection was one that changes nothing. */
private class Sent { @Volatile var any = false }

/** A body sent once: a request that changes something there may have been heard, whatever became of its answer. */
private class Once(private val bytes: ByteArray) : RequestBody() {
  override fun contentType() = if (bytes.isEmpty()) null else "application/json".toMediaType()
  override fun contentLength() = bytes.size.toLong()
  override fun isOneShot() = true
  override fun writeTo(sink: BufferedSink) { sink.write(bytes) }
}

/** The words with each name's file in its place, read as it is sent: together they may be more than the app has room for. */
private class Carrying(words: String, carries: Map<String, File>) : RequestBody() {
  /** A text's bytes, or a file. */
  private val pieces = buildList<Any> {
    var left = words
    while (true) {
      val (name, file) = carries.entries.filter { it.key in left }.minByOrNull { left.indexOf(it.key) } ?: break
      if (!file.canRead()) throw Fault("invalid", "A file it carries could not be read")
      add(left.substringBefore(name).toByteArray())
      add(file)
      left = left.substringAfter(name)
    }
    add(left.toByteArray())
  }
  private val size = pieces.sumOf { if (it is File) (it.length() + 2) / 3 * 4 else (it as ByteArray).size.toLong() }
  override fun contentType() = "application/json".toMediaType()
  override fun contentLength() = size
  override fun isOneShot() = true
  override fun writeTo(sink: BufferedSink) {
    for (piece in pieces) {
      if (piece is ByteArray) sink.write(piece)
      else (piece as File).inputStream().use { bytes ->
        // Of three bytes each, so that none but the last is filled up.
        val some = ByteArray(3 * 64 * 1024)
        while (true) {
          var n = 0
          while (n < some.size) n += bytes.read(some, n, some.size - n).takeIf { it > 0 } ?: break
          if (n == 0) break
          sink.writeUtf8(some.toByteString(0, n).base64())
        }
      }
    }
  }
}

/**
 * Whether a kept connection still leads anywhere, asked before a request that is sent once goes over it. OkHttp asks so
 * only of one left alone for ten seconds: before, what went into one the machine had just closed was cut, and might have
 * been heard for all the app knew.
 */
private object StillThere {
  private class Gone : IOException("The machine closed the connection")

  private fun gone(socket: Socket): Boolean {
    val limit = socket.soTimeout
    return try {
      socket.soTimeout = 1
      socket.getInputStream().read() // Nothing is to come before something was asked: its end, or a word of nobody's.
      true
    } catch (_: SocketTimeoutException) {
      false
    } catch (_: IOException) {
      true
    } finally {
      runCatching { socket.soTimeout = limit }
    }
  }

  val look = Interceptor { if (it.request().body != null && gone(it.connection()!!.socket())) throw Gone() else it.proceed(it.request()) }

  /** Each that is gone is out of the pool then, and nothing was sent. Past them all, the machine ends new ones too. */
  val again = Interceptor { chain ->
    repeat(KEPT) { try { return@Interceptor chain.proceed(chain.request()) } catch (_: Gone) {} }
    chain.proceed(chain.request())
  }
}

/**
 * The phone's connections to its machines. It holds what the app's JavaScript never sees — each machine's token — and
 * sends it to that machine alone: over a connection its pin proves, or to its name on the tailnet, which an authority
 * does. What is asked, and what an answer means, is the app's to say: no route is known here, and no refusal takes a
 * pairing away. Every call answers `done` once; `heard` is told what comes on the sockets.
 */
internal class Transport(private val book: Book, private val files: File, private val heard: (Map<String, Any?>) -> Unit) {
  /** Tailnet names go by this one as it is. One pool: no connection in it is another pin's, whose sockets are made by another factory. */
  private val open = OkHttpClient.Builder()
    .proxy(Proxy.NO_PROXY)
    .protocols(listOf(Protocol.HTTP_1_1))
    .addInterceptor(StillThere.again)
    .addNetworkInterceptor(StillThere.look)
    .connectionPool(ConnectionPool(KEPT, KEPT_S, TimeUnit.SECONDS))
    .dispatcher(Dispatcher().apply { maxRequestsPerHost = 16 })
    .followRedirects(false)
    .followSslRedirects(false)
    .connectTimeout(CONNECT_S, TimeUnit.SECONDS)
    .readTimeout(0, TimeUnit.SECONDS)
    .writeTimeout(0, TimeUnit.SECONDS)
    .eventListener(object : EventListener() {
      override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) { call.request().tag(Sent::class.java)?.any = false }
      override fun requestHeadersStart(call: Call) { call.request().tag(Sent::class.java)?.any = true }
    })
    .build()

  private fun trusting(trust: X509TrustManager) =
    open.newBuilder().sslSocketFactory(SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }.socketFactory, trust)

  private class Line(val client: OkHttpClient, val trust: PinnedTrust)
  /** A call or a socket under way, by the app's own id for it. */
  private class Going(val machine: String?) {
    @Volatile var call: Call? = null
    @Volatile var socket: WebSocket? = null
    @Volatile var opened = false
    @Volatile var stopped = false
    fun stop() {
      stopped = true
      call?.cancel()
      socket?.cancel()
    }
    /** One stopped before it was made ends as it is. */
    fun made() { if (stopped) stop() }
  }
  /** The pinned connections, by the certificate each was paired with. */
  private val lines = HashMap<String, Line>()
  private val going = ConcurrentHashMap<String, Going>()
  /** The ports here that lead to machines from anywhere, by the pairing and the address each is for. */
  private val gates = HashMap<String, Gate>()
  @Volatile private var closed = false

  private fun line(pin: Pin) = synchronized(lines) {
    // One made before the key was known gives way to it.
    if (pin.key != null && lines[pin.cert]?.trust?.pin?.key == null) lines.remove(pin.cert)
    lines.getOrPut(pin.cert) {
      val trust = PinnedTrust(pin) { book.learn(it) }
      // The pin says who it is. Its name is an address, which says nothing.
      Line(trusting(trust).hostnameVerifier { _, _ -> true }.build(), trust)
    }
  }

  /** The pin of a certificate, with its key where it was seen already: an old link is good still. */
  private fun pinOf(print: String): Pin {
    val pin = Pin(printOf(print), null)
    return synchronized(lines) { lines[pin.cert]?.trust?.pin?.takeIf { it.key != null } } ?: book.known(pin)
  }

  private fun begin(id: String, machine: String?) = Going(machine).also {
    if (going.putIfAbsent(id, it) != null) throw Fault("invalid", "That id is another call's")
    if (closed) it.stopped = true
  }

  private fun client(origin: HttpUrl, pin: Pin?) =
    if (origin.vouched) open else line(pin ?: throw Fault("invalid", "That address needs a certificate's fingerprint")).client

  /**
   * Where a machine's address is asked: there, or at a port here where that is its home's, from anywhere. `pages`: where
   * it shows what its agents made, which has a port of its own.
   */
  private fun reached(machine: Machine, at: String, token: String, pages: Boolean = false): HttpUrl {
    val home = lineTo(at) ?: return originOf(at)
    val name = "${machine.device} $at${if (pages) PAGES else ""}"
    return synchronized(gates) { gates[name]?.takeIf { it.stands } ?: Gate(home, token, pages).also { gates[name] = it } }.origin
  }

  private fun shutGates(which: (String) -> Boolean = { true }) = synchronized(gates) {
    gates.keys.filter(which).forEach { gates.remove(it)!!.close() }
  }

  /** A machine's token, to be sent to one of its own addresses. */
  private fun tokenFor(machine: Machine, at: String): String {
    if (at !in machine.origins) throw Fault("invalid", "That is not where the machine answers")
    return book.token(machine) ?: throw Fault("locked", "The phone cannot open this machine's token")
  }

  private fun urlOf(origin: HttpUrl, path: String): HttpUrl {
    val url = if (path.startsWith("/")) origin.newBuilder(path)?.build() else null
    if (url == null || url.host != origin.host || url.port != origin.port || !url.isHttps) throw Fault("invalid", "That is no path")
    return url
  }

  /** What is asked of a machine, with its token on it. */
  private fun signed(machine: Machine, at: String, path: String, headers: Map<String, String>): Pair<OkHttpClient, Request.Builder> {
    val token = tokenFor(machine, at)
    val origin = reached(machine, at, token)
    val url = urlOf(origin, path)
    val request = try {
      Request.Builder().url(url).headers(headers.toHeaders()).header("Authorization", "Bearer $token")
    } catch (e: IllegalArgumentException) {
      throw Fault("invalid", "That is no header", e)
    }
    return client(origin, machine.pin) to request
  }

  private fun <T> go(id: String, machine: String?, client: OkHttpClient, request: Request.Builder, limit: Long, done: (Result<T>) -> Unit, read: (Response) -> T) {
    val sent = Sent()
    val call = client.newCall(request.tag(Sent::class.java, sent).build())
    call.timeout().timeout(limit, TimeUnit.MILLISECONDS)
    val mine = begin(id, machine).also { it.call = call }
    fun end(result: Result<T>) {
      going.remove(id)
      done(if (mine.stopped && result.isFailure) Result.failure(Fault("cancelled", "Stopped")) else result)
    }
    fun failed(e: IOException) = end(Result.failure(when {
      !sent.any -> unmet(e)
      e is InterruptedIOException -> Fault("late", "No whole answer in time", e)
      else -> Fault("cut", "The connection ended before the answer did", e)
    }))
    call.enqueue(object : Callback {
      override fun onFailure(call: Call, e: IOException) = failed(e)
      override fun onResponse(call: Call, response: Response) = try {
        end(Result.success(response.use(read)))
      } catch (e: IOException) {
        failed(e)
      } catch (e: Throwable) {
        // An answer made to be read without end, or larger than the phone has room for, ends the call and not the app.
        end(Result.failure(e as? Fault ?: Fault("cut", "The answer could not be read", e)))
      }
    })
    mine.made()
  }

  /** Nothing was sent: the machine did not answer there, or another did. */
  private fun unmet(e: Throwable): Fault {
    val stranger = generateSequence(e) { it.cause }.any { it is CertificateException || it is SSLPeerUnverifiedException }
    return if (stranger) Fault("trust", "Another machine answers there", e) else Fault("unreachable", "No answer there", e)
  }

  private fun said(response: Response): Map<String, String> =
    response.headers.names().filterNot { it.equals("set-cookie", true) }.associate { it.lowercase() to response.headers(it).joinToString(", ") }

  private fun text(response: Response, most: Long = TEXT_MOST): Reply {
    val body = response.body!!
    if (body.source().request(most + 1)) throw Fault("large", "The answer is too large to hand over as text")
    return Reply(response.code, said(response), body.string())
  }

  private fun saved(response: Response, to: File): Reply {
    fun <T> kept(what: () -> T) = try { what() } catch (e: IOException) { throw Fault("full", "The file could not be kept", e) }
    val part = kept { File.createTempFile("part", null, to.parentFile!!.apply { mkdirs() }) }
    try {
      part.sink().use { out ->
        val piece = Buffer()
        while (response.body!!.source().read(piece, 64 * 1024) != -1L) kept { out.write(piece, piece.size) }
      }
      to.delete()
      if (!part.renameTo(to)) throw Fault("full", "The file could not be kept")
    } finally {
      part.delete()
    }
    return Reply(response.code, said(response), "", to)
  }

  /**
   * The fingerprint of the certificate shown at an address the person typed, for them to compare with their computer's.
   * Nothing is asked of whoever answers there.
   */
  fun certificate(id: String, at: String, done: (Result<String>) -> Unit) = asked(done) {
    val seen = OnlyLooks()
    go(id, null, trusting(seen).build(), Request.Builder().url(originOf(at)), PAIR_MS, { end -> done(seen.print?.let { Result.success(it) } ?: end) }) {
      throw Fault("trust", "It showed no certificate")
    }
  }

  /** What a machine says of itself to anyone, before this phone is paired with it. */
  fun look(id: String, target: Target, done: (Result<Reply>) -> Unit) = asked(done) {
    val origin = originOf(target.origin)
    go(id, null, client(origin, target.print?.let(::pinOf)), Request.Builder().url(origin.newBuilder("/.well-known/filament")!!.build()), PAIR_MS, done) { text(it, WHO_MOST) }
  }

  /** Pairs this phone by a code, which works once: where the answer was cut, the code may be used up. */
  fun pair(id: String, target: Target, code: String, name: String, done: (Result<Paired>) -> Unit) = asked(done) {
    val origin = originOf(target.origin)
    val pin = target.print?.let(::pinOf)
    val claim = JSONObject().put("code", code).put("name", name).toString().toByteArray()
    val request = Request.Builder().url(origin.newBuilder("/api/remote/claim")!!.build()).post(Once(claim))
    go(id, null, client(origin, pin), request, PAIR_MS, done) { response ->
      val reply = text(response, WHO_MOST)
      if (reply.status != 200) return@go Paired(null, reply)
      val said = JSONObject(reply.body)
      val (machine, device) = said.getJSONObject("machine") to said.getJSONObject("device")
      val now = Machine(
        machine.getString("id").lowercase(), device.getString("id"), device.getString("scope"), machine.getString("name"), listOf(target.origin),
        pin?.let { pinOf(it.cert) }, "",
      )
      val token = said.getString("token")
      try {
        keepNew(now, token) { going[id]?.stopped == true }
      } catch (e: Exception) {
        signOut(now, token)
        throw e as? Fault ?: Fault("unsaved", "The pairing could not be written down", e)
      }
    }
  }

  /** Writes a new pairing down. One this phone had with that machine is signed out there, by the way this one came. */
  private fun keepNew(machine: Machine, token: String, stopped: () -> Boolean): Paired {
    val old = book.all().firstOrNull { it.id == machine.id }
    if (old != null && !isSame(old, machine, token)) throw Fault("taken", "It says it is a machine this phone is paired with, and does not know the phone")
    if (stopped()) throw Fault("cancelled", "Stopped")
    val oldToken = old?.let(book::token)
    val now = book.seal(machine, token).also(book::put)
    if (oldToken != null) signOut(now, oldToken)
    return Paired(now, null)
  }

  /**
   * Whether the machine just paired with is the one kept under its id. A machine says its id unasked, so another one
   * could say it and be written to in its place: it is taken for the same where its certificate or its key is, or its
   * name on the tailnet, or where it lists the device this phone had there, which no other knows (the command line's
   * rule, services/machines/remotes.js `notKept`).
   */
  private fun isSame(old: Machine, now: Machine, token: String): Boolean {
    val (was, its) = old.pin to now.pin
    if (if (its == null) now.origins[0] in old.origins else was != null && (its.cert == was.cert || its.key != null && its.key == was.key)) return true
    val origin = originOf(now.origins[0])
    val request = Request.Builder().url(origin.newBuilder("/api/remote/devices")!!.build()).header("Authorization", "Bearer $token")
    val call = client(origin, its).newCall(request.build()).apply { timeout().timeout(PAIR_MS, TimeUnit.MILLISECONDS) }
    return try {
      val devices = JSONObject(call.execute().use(::text).body).getJSONArray("devices")
      (0 until devices.length()).any { devices.getJSONObject(it).getString("id") == old.device }
    } catch (_: Exception) {
      false // It lists none: a device that only reads is told of no other.
    }
  }

  /** Its answer changes nothing here: a machine out of reach keeps a device its person can take off its list. */
  private fun signOut(machine: Machine, token: String) {
    val origin = originOf(machine.origins.first())
    val request = Request.Builder().url(origin.newBuilder("/api/remote/sign-out")!!.build()).header("Authorization", "Bearer $token").post(Once(ByteArray(0)))
    client(origin, machine.pin).newCall(request.build()).apply { timeout().timeout(PAIR_MS, TimeUnit.MILLISECONDS) }.enqueue(object : Callback {
      override fun onFailure(call: Call, e: IOException) = Unit
      override fun onResponse(call: Call, response: Response) = response.close()
    })
  }

  /** Each machine, and whether its token can be opened. */
  fun machines(): List<Pair<Machine, Boolean>> = book.all().map { it to opens(it) }
  fun opens(machine: Machine) = book.token(machine) != null

  /** Where a machine answers now, by its own word: the app read it over a way that proved the machine. */
  fun keep(id: String, origins: List<String>, print: String?): Machine {
    val said = print?.let(::pinOf)
    if (origins.isEmpty()) throw Fault("invalid", "A machine answers somewhere")
    val named = origins.all { lineTo(it) == null && originOf(it).vouched }
    return book.change(id) {
      val pin = said?.takeIf { new -> new.cert != it.pin?.cert } ?: it.pin
      if (!named && pin == null) throw Fault("invalid", "An address on a network needs a certificate's fingerprint")
      it.copy(origins = origins, pin = pin)
    }
  }

  /** Lets a machine go here. Signing out there is asked for before it. */
  fun forget(id: String) {
    val machine = book.get(id)
    book.drop(id)
    going.values.filter { it.machine == id }.forEach { it.stop() }
    synchronized(lines) { machine.pin?.let { lines.remove(it.cert) } }
    shutGates { it.startsWith("${machine.device} ") }
    folder(id).deleteRecursively()
  }

  /** Its files. A machine names itself, so its name is no folder's. */
  private fun folder(id: String) = File(files, id.encodeUtf8().sha256().hex())

  fun request(id: String, machine: String, ask: Ask, done: (Result<Reply>) -> Unit) = asked(done) {
    val (client, request) = signed(book.get(machine), ask.origin, ask.path, ask.headers)
    if (!ask.method.matches(Regex("[A-Z]+"))) throw Fault("invalid", "That is no method")
    if (ask.method == "GET") request.get() else request.method(ask.method, if (ask.carries.isEmpty()) Once((ask.body ?: "").toByteArray()) else Carrying(ask.body ?: "", ask.carries))
    go(id, machine, client, request, ask.limit, done) { response ->
      if (ask.head && response.isSuccessful) Reply(response.code, said(response), "")
      else if (ask.file && response.isSuccessful) saved(response, File(folder(machine), ask.path.encodeUtf8().sha256().hex())) else text(response)
    }
  }

  /**
   * Where a page its agents made is shown from: `page`, its address as the machine gives it on that way, with a pass in
   * it that opens it alone for some hours. Who answers there is held to the machine's pin from then on.
   */
  fun page(id: String, machine: String, at: String, page: String, done: (Result<Shown>) -> Unit) = asked(done) {
    val its = book.get(machine)
    val token = tokenFor(its, at)
    val said = page.toHttpUrlOrNull() ?: throw Fault("invalid", "That is no page's address")
    val far = lineTo(at) != null
    val from = if (far) reached(its, at, token, pages = true) else originOf(said.newBuilder("/")!!.username("").password("").build().toString())
    if (!far && (from.host != originOf(at).host || said.username != "" || said.password != "")) throw Fault("invalid", "That page is another machine's")
    val request = Request.Builder().url(urlOf(from, said.encodedPath)).header("Authorization", "Bearer $token")
    go(id, machine, client(from, its.pin), request, PAIR_MS, { end: Result<Shown> ->
      // A port here that leads nowhere any more is made anew the next time.
      if ((end.exceptionOrNull() as? Fault)?.reason == "unreachable") shutGates { it == "${its.device} $at$PAGES" }
      done(end)
    }) { response ->
      if (response.code != 302) return@go Shown(null, response.code)
      val led = response.header("location")?.takeIf { "/~" in it }?.let { urlOf(from, it) } ?: throw Fault("cut", "The answer could not be read")
      Pages.expect(from, if (from.vouched) null else its.pin?.let { pinOf(it.cert) })
      Shown(led, response.code)
    }
  }

  /**
   * Opens a socket. What comes on it is `heard` under its id: `open`, each `text`, and one `end`, its reason. A message
   * may be of any size, as OkHttp hands each over whole: a machine the person paired with is trusted that far.
   */
  fun connect(id: String, machine: String, origin: String, path: String) {
    try {
      val (client, request) = signed(book.get(machine), origin, path, emptyMap())
      val mine = begin(id, machine)
      fun end(reason: String, status: Int = 0) {
        if (going.remove(id, mine)) heard(mapOf("id" to id, "end" to if (mine.stopped) "cancelled" else reason, "status" to status))
      }
      mine.socket = client.newBuilder().callTimeout(UPGRADE_S, TimeUnit.SECONDS).pingInterval(PING_S, TimeUnit.SECONDS).build().newWebSocket(request.build(), object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
          mine.opened = true
          if (going[id] === mine) heard(mapOf("id" to id, "open" to true))
        }
        private var framed = 0L
        override fun onMessage(webSocket: WebSocket, text: String) {
          if (going[id] !== mine) return
          if (!Casts.shared.take(text)) return heard(mapOf("id" to id, "text" to text))
          // The line is there, though the app is shown none of it.
          val now = System.nanoTime()
          if (framed != 0L && now - framed < 1_000_000_000) return
          framed = now
          heard(mapOf("id" to id, "frames" to true))
        }
        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null) }
        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = end("closed")
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = when {
          mine.opened -> end("cut")
          response != null -> end("refused", response.code)
          else -> end(unmet(t).reason)
        }
      })
      mine.made()
    } catch (e: Exception) {
      heard(mapOf("id" to id, "end" to ((e as? Fault)?.reason ?: "invalid"), "status" to 0))
    }
  }

  /** Says something on a socket. What it does not take, for its size or as the socket ended, was not said. */
  fun send(id: String, text: String) {
    if (going[id]?.socket?.send(text) != true) throw Fault("unreachable", "The socket did not take it")
  }

  /** Stops a call, or closes a socket. */
  fun cancel(id: String) { going[id]?.stop() }

  /**
   * Lets go of the connections kept for the next call, and of the ports here: the phone slept or went to another network,
   * and they may lead nowhere. A port a page is shown from stays: it goes on asking there, by connections anew.
   */
  fun refresh() {
    shutGates { !it.endsWith(PAGES) }
    synchronized(gates) { gates.values.forEach { it.cut() } }
    open.connectionPool.evictAll()
  }

  fun close() {
    closed = true
    going.values.forEach { it.stop() }
    shutGates()
  }

  private inline fun <T> asked(noinline done: (Result<T>) -> Unit, start: () -> Unit) = try {
    start()
  } catch (e: Exception) {
    done(Result.failure(e as? Fault ?: Fault("invalid", "That cannot be asked", e)))
  }
}
