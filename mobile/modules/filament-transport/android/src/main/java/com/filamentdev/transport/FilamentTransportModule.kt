package com.filamentdev.transport

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.coroutines.resume
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

class FilamentTransportModule : Module() {
  private val calls = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private lateinit var transport: Transport

  private suspend fun askPermission() = withContext(Dispatchers.Main) {
    val permissions = appContext.permissions ?: throw Failure()
    val finished = withTimeoutOrNull(60000) {
      suspendCancellableCoroutine<Unit> { continuation ->
        permissions.askForPermissions({ continuation.resume(Unit) }, LOCAL_NETWORK)
      }
    }
    ensure(finished != null)
  }

  private fun run(promise: Promise, action: suspend () -> Any?) {
    calls.launch(start = CoroutineStart.UNDISPATCHED) {
      try {
        promise.resolve(action())
      } catch (error: Exception) {
        promise.reject(error.failure().reason, "Filament connection failed", null)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FilamentTransport")
    Events("stream")
    OnCreate {
      val context = appContext.reactContext?.applicationContext ?: throw Failure()
      transport = Transport(context, { sendEvent("stream", it) }, ::askPermission)
    }
    OnDestroy {
      if (::transport.isInitialized) transport.shutdown()
      calls.cancel()
    }

    AsyncFunction("pair") { target: Fields, promise: Promise ->
      run(promise) { transport.pair(target) }
    }
    AsyncFunction("devices") { promise: Promise ->
      run(promise) { transport.devices() }
    }
    AsyncFunction("forget") { handle: String, promise: Promise ->
      run(promise) { transport.forget(handle); null }
    }
    AsyncFunction("request") { handle: String, id: String, fields: Fields, promise: Promise ->
      run(promise) { transport.request(handle, id, fields) }
    }
    AsyncFunction("open") { handle: String, id: String, fields: Fields, promise: Promise ->
      run(promise) { transport.open(handle, id, fields); null }
    }
    AsyncFunction("send") { id: String, fields: Fields, promise: Promise ->
      run(promise) { transport.send(id, fields); null }
    }
    Function("cancel") { id: String ->
      transport.cancel(id)
      Unit
    }
  }
}
