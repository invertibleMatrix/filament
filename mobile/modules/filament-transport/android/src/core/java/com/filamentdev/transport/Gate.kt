package com.filamentdev.transport

import java.io.DataInputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.URISyntaxException
import java.nio.ByteBuffer
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.concurrent.thread
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okio.ByteString.Companion.encodeUtf8

/** The most one piece holds, sealed, and how long a home may take to answer. */
private const val PIECE_MOST = 16 * 1024
private const val TAG = 16
private const val ANSWER_MS = 10_000
/** The most connections one port here has at once. The door holds 32 of a phone's, and lets its oldest go for more. */
private const val PASSAGES_MOST = 24

/** Where a home lets this phone in from anywhere. */
internal data class Door(val host: String, val port: Int)

/** Such a place as the app writes it: "line://host:port". Null for any other address. */
internal fun lineTo(text: String): Door? {
  if (!text.startsWith("line:")) return null
  val at = try { URI(text) } catch (_: URISyntaxException) { null }
  if (at?.host.isNullOrEmpty() || at!!.port !in 1..65535 || at.rawUserInfo != null || !at.rawPath.isNullOrEmpty() || at.rawQuery != null || at.rawFragment != null) {
    throw Fault("invalid", "That is no machine's address")
  }
  return Door(at.host.removeSurrounding("[", "]"), at.port)
}

private fun sign(key: ByteArray, words: ByteArray): ByteArray = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, algorithm)); doFinal(words) }

/**
 * What this phone and a machine prove to each other at its home's door (the computer's services/link/phone.js): a
 * secret both make of the pairing's token, which only says who calls. What goes inside is the machine's own https.
 */
private class Words(token: String) {
  private val secret = sign(token.encodeUtf8().sha256().hex().toByteArray(), "filament device\nphone line".toByteArray())
  private val mine = ByteArray(16).also(SecureRandom()::nextBytes)

  private fun says(who: String, once: ByteArray) = "$NAME $who\n".toByteArray() + once
  val knock get() = mine + sign(secret, says("phone", mine))

  /** What each side seals with, the phone's first, where the door's answer proves it is the machine's; else null. */
  fun keys(answer: ByteArray): Pair<Pieces, Pieces>? {
    val once = mine + answer.copyOf(16)
    if (!MessageDigest.isEqual(answer.copyOfRange(16, answer.size), sign(secret, says("door", once)))) return null
    // HKDF, whose first block is all that is asked of it.
    fun key(who: String) = Pieces(sign(sign(once, secret), "$NAME $who".toByteArray() + 1))
    return key("phone") to key("door")
  }

  private companion object { const val NAME = "filament phone line 1" }
}

/** One side's pieces, each in its place. */
private class Pieces(key: ByteArray) {
  private val key = SecretKeySpec(key, "AES")
  private val cipher = Cipher.getInstance("AES/GCM/NoPadding")
  private var at = 0L

  private fun run(mode: Int, head: ByteArray, bytes: ByteArray, size: Int): ByteArray {
    cipher.init(mode, key, GCMParameterSpec(TAG * 8, ByteBuffer.allocate(12).putInt(0).putLong(at++).array()))
    cipher.updateAAD(head)
    return cipher.doFinal(bytes, 0, size)
  }
  fun seal(piece: ByteArray, size: Int = piece.size): ByteArray {
    val head = ByteBuffer.allocate(4).putInt(size + TAG).array()
    return head + run(Cipher.ENCRYPT_MODE, head, piece, size)
  }
  fun open(head: ByteArray, sealed: ByteArray) = run(Cipher.DECRYPT_MODE, head, sealed, sealed.size)
}

/**
 * A port of this phone's own loopback that leads to a machine from anywhere, so that it is asked there as at any other
 * address of its: each connection to the port goes on to the home's door by one of its own. `pages`: it leads to where
 * the machine shows what its agents made, and not to the machine itself.
 */
internal class Gate(private val home: Door, private val token: String, pages: Boolean) {
  private val listener = try { ServerSocket(0, 50, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))) } catch (e: IOException) { throw Fault("unreachable", "No port here for it", e) }
  private val says = "{\"near\":${listener.localPort}${if (pages) ",\"art\":1" else ""}}"
  /** What goes through now. */
  private val through = ConcurrentHashMap.newKeySet<Passage>()
  val origin: HttpUrl = "https://127.0.0.1:${listener.localPort}".toHttpUrl()
  /** Whether it takes connections still. */
  val stands get() = !listener.isClosed

  init {
    thread(isDaemon = true, name = "filament gate") {
      try {
        while (true) {
          val near = listener.accept()
          if (through.size < PASSAGES_MOST) Passage(near).also(through::add).begin() else near.close()
        }
      } catch (_: IOException) {
        close()
      }
    }
  }

  /** It takes no more; what goes through goes on. */
  fun close() { runCatching { listener.close() } }
  /** What goes through is over; its port stays, for whoever asks at it again. */
  fun cut() = through.forEach { it.stop() }

  /** One connection through the gate. It is over with either end. */
  private inner class Passage(private val near: Socket) {
    private val far = Socket()
    private val ended = AtomicInteger()

    fun stop() {
      through.remove(this)
      runCatching { near.close() }
      runCatching { far.close() }
    }

    private fun run(what: () -> Unit) = thread(isDaemon = true, name = "filament passage") {
      try { what() } catch (_: IOException) { stop() } catch (_: GeneralSecurityException) { stop() }
    }

    fun begin() = run {
      far.tcpNoDelay = true
      far.keepAlive = true
      far.soTimeout = ANSWER_MS
      far.connect(InetSocketAddress(home.host, home.port), ANSWER_MS)
      val words = Words(token)
      far.getOutputStream().write(words.knock)
      val from = DataInputStream(far.getInputStream().buffered(PIECE_MOST))
      val (out, back) = words.keys(ByteArray(48).also(from::readFully)) ?: return@run stop()
      far.soTimeout = 0
      far.getOutputStream().write(out.seal(says.toByteArray()))
      run { goes(out) }
      comes(from, back)
    }

    /** From the phone to its machine. */
    private fun goes(pieces: Pieces) {
      val some = ByteArray(PIECE_MOST)
      while (true) {
        val n = near.getInputStream().read(some)
        if (n < 0) return end(far)
        far.getOutputStream().write(pieces.seal(some, n))
      }
    }

    /** From the machine to the phone. */
    private fun comes(from: DataInputStream, pieces: Pieces) {
      while (true) {
        val first = from.read()
        if (first < 0) return end(near)
        val head = ByteArray(4).also { it[0] = first.toByte(); from.readFully(it, 1, 3) }
        val size = ByteBuffer.wrap(head).int
        if (size <= TAG || size > PIECE_MOST + TAG) return stop()
        near.getOutputStream().write(pieces.open(head, ByteArray(size).also(from::readFully)))
      }
    }

    /** One way is over: its end is passed on, and with the second both are let go. */
    private fun end(to: Socket) {
      to.shutdownOutput()
      if (ended.incrementAndGet() == 2) stop()
    }
  }
}
