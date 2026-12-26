package com.filamentdev.transport

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import java.io.IOException
import java.util.UUID
import javax.net.ssl.SSLException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

internal const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"

internal fun Exception.failure(): Failure = when (this) {
  is Failure -> this
  is CancellationException -> Failure("cancel")
  is SSLException -> Failure("trust")
  is IOException -> Failure("offline")
  else -> Failure()
}

internal class Transport(
  private val context: Context,
  private val emit: (Map<String, String>) -> Unit,
  private val askPermission: suspend () -> Unit = {}
) {
  private val store = DeviceStore(context)
  private val streams = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val active = mutableMapOf<String, Operation>()
  private var stopped = false

  private suspend fun authorize(origin: HttpUrl, pairing: Boolean = false) {
    if (origin.loopback() || Build.VERSION.SDK_INT < 37 || context.applicationInfo.targetSdkVersion < 37) return
    if (pairing && context.checkSelfPermission(LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED) {
      askPermission()
    }
    ensure(context.checkSelfPermission(LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED)
  }

  // Register before dispatch. A cancelled ID may be reused without reviving the old worker.
  private inner class Operation(val id: String, val handle: String?, stream: Boolean) {
    val opening = if (stream) CompletableDeferred<Unit>() else null
    var abort: (() -> Unit)? = null
    var sender: ((String) -> Unit)? = null

    fun check() = ensure(active[id] === this && !stopped, "cancel")

    fun bind(cancel: () -> Unit) = synchronized(active) {
      check()
      abort = cancel
    }

    fun opened(send: ((String) -> Unit)?) = synchronized(active) {
      check()
      sender = send
      opening!!.complete(Unit)
      emit(mapOf("id" to id, "type" to "open"))
    }

    fun message(body: String) = synchronized(active) {
      check()
      emit(mapOf("id" to id, "type" to "message", "body" to publicText(body)))
    }

    fun finish(reason: String) = synchronized(active) {
      if (active[id] !== this) return@synchronized
      active.remove(id)
      runCatching { abort?.invoke() }
      if (opening != null) {
        opening.completeExceptionally(Failure(reason))
        if (!stopped) emit(mapOf("id" to id, "type" to "closed", "reason" to reason))
      }
    }
  }

  private fun register(id: String, handle: String?, stream: Boolean): Operation = synchronized(active) {
    ensure(!stopped, "cancel")
    ensure(identifier(id) !in active)
    ensure(active.size < 32, "busy")
    Operation(id, handle, stream).also { active[id] = it }
  }

  private suspend fun <T> perform(
    id: String = UUID.randomUUID().toString(),
    handle: String? = null,
    block: suspend (Operation) -> T
  ): T {
    val op = register(id, handle, false)
    try {
      val result = withContext(Dispatchers.IO) { block(op) }
      synchronized(active) {
        op.check()
        active.remove(id)
      }
      return result
    } catch (e: Exception) {
      synchronized(active) {
        op.check()
        active.remove(id)
      }
      throw e.failure()
    }
  }

  private fun close(handle: String, except: Operation? = null) {
    active.values.filter { it.handle == handle && it !== except }.forEach { it.finish("cancel") }
  }

  suspend fun pair(fields: Fields): Map<String, String> = perform { op ->
    val target = PairTarget(fields)
    val origin = target.origin
    authorize(origin, pairing = true)
    fun pinned(path: String, body: String? = null): Pair<Reply, String> {
      val request = Request.Builder().url(origin.newBuilder().encodedPath(path).build())
      if (body != null) request.post(body.toRequestBody("application/json".toMediaType()))
      val pin = Pinned(origin, target.fingerprint, pairing = true)
      return pin.exchange(request.build(), IDENTITY_LIMIT, op::bind) to pin.spki
    }
    val (info, key) = pinned("/.well-known/filament")
    val machine = discovery(info.identity())
    val (claim, _) = pinned("/api/remote/claim", target.body)
    val item = Credential.claim(claim.identity(), machine, origin, key)
    val me = item.request(mapOf("method" to "GET", "path" to "/api/remote/me"))
    item.verify(Pinned(origin, key).exchange(me, IDENTITY_LIMIT, op::bind).identity())
    synchronized(active) {
      op.check()
      store.update { entries ->
        val (old, kept) = entries.partition { it.origin == origin && it.machineId == machine }
        old.forEach { close(it.handle) }
        kept + item
      }
    }
    item.descriptor()
  }

  suspend fun devices() = perform {
    store.load().sortedBy { it.handle }.map { it.descriptor() }
  }

  private fun remove(handle: String, except: Operation? = null) = synchronized(active) {
    close(handle, except)
    store.update { entries -> entries.filterNot { it.handle == handle } }
  }

  suspend fun forget(handle: String) = perform { remove(handle) }

  private suspend fun credential(handle: String): Credential {
    val item = store.load().firstOrNull { it.handle == handle } ?: throw Failure()
    authorize(item.origin)
    return item
  }

  suspend fun request(handle: String, id: String, fields: Fields): Fields = perform(id, handle) { op ->
    val item = credential(handle)
    val request = item.request(fields)
    val path = request.url.encodedPath
    val me = path == "/api/remote/me"
    val reply = Pinned(item.origin, item.spki).exchange(request, if (me) IDENTITY_LIMIT else FRAME_LIMIT, op::bind)
    if (me && reply.status == 200) {
      try {
        item.verify(reply.identity())
      } catch (_: Exception) {
        remove(handle, op)
        throw Failure()
      }
    }
    if ((me && reply.status in listOf(401, 403)) ||
      (path == "/api/remote/sign-out" && request.method == "POST" && reply.status in 200..299)
    ) remove(handle, op)
    mapOf("status" to reply.status, "body" to publicText(reply.body))
  }

  suspend fun open(handle: String, id: String, fields: Fields) {
    val op = register(id, handle, true)
    streams.launch {
      val reason = try {
        val item = credential(handle)
        val request = item.stream(fields)
        val pin = Pinned(item.origin, item.spki)
        if (fields["kind"] == "events") {
          val call = pin.client(true).newCall(request)
          op.bind(call::cancel)
          call.execute().use { response ->
            ensure(response.code == 200)
            val body = response.body ?: throw Failure()
            ensure(body.contentType()?.let { it.type == "text" && it.subtype == "event-stream" } == true)
            op.opened(null)
            readEvents(body.source(), op::message)
          }
        } else {
          RunSocket().listen(pin, request, op::bind, op::opened, op::message)
        }
        "offline"
      } catch (e: Exception) {
        e.failure().reason
      }
      op.finish(reason)
    }
    op.opening!!.await()
  }

  suspend fun send(id: String, fields: Fields) {
    val frame = follow(fields)
    val (op, send) = synchronized(active) {
      val op = active[id] ?: throw Failure()
      op to (op.sender ?: throw Failure())
    }
    withContext(Dispatchers.IO) {
      try {
        send(frame)
      } catch (e: Exception) {
        op.finish(e.failure().reason)
        throw e.failure()
      }
      synchronized(active) { op.check() }
    }
  }

  fun cancel(id: String) = synchronized(active) { active[id]?.finish("cancel") }

  fun shutdown() = synchronized(active) {
    stopped = true
    active.values.toList().forEach { it.finish("cancel") }
    streams.cancel()
  }
}
