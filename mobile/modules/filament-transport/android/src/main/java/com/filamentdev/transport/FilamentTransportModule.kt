package com.filamentdev.transport

import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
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
  internal fun ask() = Ask(origin, method, path, headers, body, carries.mapValues { fileOf(it.value) }, limit, file, head)
}

private fun fileOf(address: String) = File(Uri.parse(address).path ?: "")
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

    OnActivityResult { _, said -> PageView.chose(said.requestCode, said.resultCode, said.data) }

    Constant("lines") { true }
    // Expo's files are let into no folder of the app's but this one and its cache. res/xml keeps all of it on this phone.
    Constant("folder") { File(context.filesDir, "store").path }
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
    AsyncFunction("page") { id: String, machine: String, origin: String, page: String, promise: Promise ->
      transport.page(id, machine, origin, page, promise.answer { mapOf("url" to it.url?.toString(), "status" to it.status) })
    }
    AsyncFunction("cancel") { id: String -> transport.cancel(id) }
    AsyncFunction("refresh") { -> transport.refresh() }

    AsyncFunction("keepFile") { file: String, promise: Promise -> promise.settle { Hands.keep(context, fileOf(file))?.toString() } }
    AsyncFunction("sendFile") { content: String, name: String -> Hands.send(appContext.throwingActivity, Uri.parse(content), name) }
    AsyncFunction("bars") { dark: Boolean -> appContext.currentActivity?.let { Hands.bars(it.window, dark) } }.runOnQueue(Queues.MAIN)

    Constant("pages") { true }
    View(PageView::class) {
      Events("onSaid", "onLink", "onAway", "onFile")
      Prop("page") { view: PageView, page: PageRecord -> view.show(page) }
      AsyncFunction("tell") { view: PageView, words: String -> view.tell(words) }
      OnViewDestroys { view: PageView -> view.end() }
    }

    Constant("casts") { true }
    View(CastView::class) {
      Events("onShown", "onSeen", "onLost")
      Prop("cast") { view: CastView, key: String -> view.show(key) }
      OnViewDestroys { view: CastView -> view.end() }
    }
  }
}
