package com.filamentdev.transport

import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class TargetRecord : Record {
  @Field val origin: String = ""
  @Field val print: String? = null
  internal fun target() = Target(origin, print)
}

class AskRecord : Record {
  @Field val origin: String = ""
  @Field val method: String = "GET"
  @Field val path: String = ""
  @Field val headers: Map<String, String> = emptyMap()
  @Field val body: String? = null
  @Field val carries: Map<String, String> = emptyMap()
  @Field val limit: Long = 30_000
  @Field val file: Boolean = false
  @Field val head: Boolean = false
  internal fun ask() = Ask(origin, method, path, headers, body, carries.mapValues { File(Uri.parse(it.value).path ?: "") }, limit, file, head)
}

private fun Machine.said(open: Boolean) =
  mapOf("id" to id, "device" to device, "scope" to scope, "name" to name, "origins" to origins, "locked" to !open)
private fun Reply.said() = mapOf("status" to status, "headers" to headers, "body" to body, "file" to file?.let { Uri.fromFile(it).toString() })

private fun Promise.fail(e: Throwable) = reject((e as? Fault)?.reason ?: "invalid", e.message, e)
private fun <T> Promise.answer(said: (T) -> Any?) = { result: Result<T> -> result.fold({ resolve(said(it)) }, ::fail) }
private inline fun Promise.settle(what: () -> Any?) = try { resolve(what()) } catch (e: Exception) { fail(e) }

/** The connection, as index.ts names it. Its functions run one after another, so a stop never comes before what it stops. */
class FilamentTransportModule : Module() {
  private lateinit var transport: Transport

  private val context get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FilamentTransport")
    Events("socket")

    OnCreate {
      transport = Transport(Book(PrivateFile(context), HardwareKey()), File(context.cacheDir, "machines")) { sendEvent("socket", it) }
    }
    OnDestroy { if (::transport.isInitialized) transport.close() }

    Constant("folder") { File(context.noBackupFilesDir, "store").path }
    AsyncFunction("phone") { -> Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)?.ifBlank { null } ?: Build.MODEL }
    AsyncFunction("certificate") { id: String, origin: String, promise: Promise -> transport.certificate(id, origin, promise.answer { it }) }
    AsyncFunction("look") { id: String, target: TargetRecord, promise: Promise ->
      transport.look(id, target.target(), promise.answer { it.said() })
    }
    AsyncFunction("pair") { id: String, target: TargetRecord, code: String, name: String, promise: Promise ->
      transport.pair(id, target.target(), code, name, promise.answer { mapOf("machine" to it.machine?.said(true), "refused" to it.refused?.said()) })
    }
    AsyncFunction("machines") { promise: Promise -> promise.settle { transport.machines().map { (machine, open) -> machine.said(open) } } }
    AsyncFunction("keep") { machine: String, origins: List<String>, print: String?, promise: Promise ->
      promise.settle { transport.keep(machine, origins, print).let { it.said(transport.opens(it)) } }
    }
    AsyncFunction("forget") { machine: String, promise: Promise -> promise.settle { transport.forget(machine); null } }
    AsyncFunction("request") { id: String, machine: String, ask: AskRecord, promise: Promise ->
      transport.request(id, machine, ask.ask(), promise.answer { it.said() })
    }
    AsyncFunction("connect") { id: String, machine: String, origin: String, path: String -> transport.connect(id, machine, origin, path) }
    AsyncFunction("send") { id: String, text: String, promise: Promise -> promise.settle { transport.send(id, text); null } }
    AsyncFunction("cancel") { id: String -> transport.cancel(id) }
    AsyncFunction("refresh") { -> transport.refresh() }
  }
}
