package com.filamentdev.transport

import java.io.File
import java.net.URI
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/** A program of ../, which says in its first line where it is. */
internal class Host(script: String) : AutoCloseable {
  private val process = ProcessBuilder("node", "test/transport/$script").redirectError(ProcessBuilder.Redirect.INHERIT).start()
  val said = JSONObject(process.inputStream.bufferedReader().readLine() ?: throw AssertionError("$script did not start"))
  val origin: String = said.getString("origin")
  /** Its home's door, and where it shows what its agents made. */
  val line: String get() = said.getString("line")
  val pages: String get() = said.getString("pages")
  fun tell(what: String): String = URI(said.getString("told") + what).toURL().readText()
  fun count(what: String) = JSONObject(tell("/counts")).optInt(what)
  override fun close() {
    process.outputStream.close()
    if (!process.waitFor(20, TimeUnit.SECONDS)) process.destroyForcibly()
  }
}

/** A phone: its key, which it can lose, and its shelf, which can be full. */
internal class Phone(private val files: File) {
  private fun newKey(): SecretKey = KeyGenerator.getInstance("AES").run { init(256); generateKey() }
  var key = newKey()
  var kept: ByteArray? = null
  var full = false
  val heard = LinkedBlockingQueue<Map<String, Any?>>()
  private val shelf = object : Shelf {
    override fun read() = kept
    override fun write(bytes: ByteArray) { if (full) throw java.io.IOException("No room") else kept = bytes }
  }
  private val seal = object : Seal {
    private fun run(mode: Int, iv: ByteArray, words: ByteArray, about: ByteArray) = Cipher.getInstance("AES/GCM/NoPadding").run {
      init(mode, key, GCMParameterSpec(128, iv)); updateAAD(about); doFinal(words)
    }
    override fun close(words: ByteArray, about: ByteArray) = ByteArray(12).also(SecureRandom()::nextBytes).let { it + run(Cipher.ENCRYPT_MODE, it, words, about) }
    override fun open(sealed: ByteArray, about: ByteArray) = run(Cipher.DECRYPT_MODE, sealed.copyOf(12), sealed.copyOfRange(12, sealed.size), about)
  }
  var transport = start()
    private set

  private fun start() = Transport(Book(shelf, seal), files) { heard.add(it) }
  fun restart() { transport.close(); transport = start() }
  fun loseKey() { key = newKey(); restart() }

  private var ids = 0
  fun <T> wait(ask: (String, (Result<T>) -> Unit) -> Unit): T {
    val done = CompletableFuture<Result<T>>()
    ask("call${ids++}") { done.complete(it) }
    return done.get(30, TimeUnit.SECONDS).getOrThrow()
  }
  fun pair(target: Target, code: String = "TESTAPP2") = wait<Paired> { id, done -> transport.pair(id, target, code, "Test phone", done) }
  fun ask(machine: Machine, ask: Ask) = wait<Reply> { id, done -> transport.request(id, machine.id, ask, done) }
  fun get(machine: Machine, path: String, file: Boolean = false) = ask(machine, Ask(machine.origins[0], "GET", path, file = file))
  fun post(machine: Machine, path: String, body: String? = null, headers: Map<String, String> = emptyMap()) =
    ask(machine, Ask(machine.origins[0], "POST", path, headers, body))
  fun page(machine: Machine, page: String, from: String = machine.origins[0]) = wait<Shown> { id, done -> transport.page(id, machine.id, from, page, done) }
  fun next(): Map<String, Any?> = heard.poll(20, TimeUnit.SECONDS) ?: throw AssertionError("Nothing was heard")
}

internal fun why(what: () -> Unit): String = try { what(); "nothing" } catch (e: Fault) { e.reason }
