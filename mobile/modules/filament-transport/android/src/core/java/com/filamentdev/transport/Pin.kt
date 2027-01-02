package com.filamentdev.transport

import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.X509TrustManager
import okio.ByteString.Companion.toByteString

/** Who a machine is on a network: the certificate it said it has as it was paired, and that certificate's own key. SHA-256 each, in hex. */
internal data class Pin(val cert: String, val key: String?) {
  /** The pin with the key of a certificate that is the machine's; null where it is another's. */
  fun seen(leaf: X509Certificate): Pin? {
    val its = leaf.publicKey.encoded.toByteString().sha256().hex()
    return Pin(cert, its).takeIf { if (key != null) its == key else leaf.encoded.toByteString().sha256().hex() == cert }
  }
}

/** A fingerprint as a person or a machine writes it: with colons or spaces, in either case. */
internal fun printOf(text: String): String {
  val print = text.filterNot { it == ':' || it.isWhitespace() }.lowercase()
  if (!print.matches(Regex("[0-9a-f]{64}"))) throw Fault("invalid", "That is no certificate's fingerprint")
  return print
}

/**
 * Trusts one machine. No authority vouches for the certificate it serves on a network, so the one whose fingerprint the
 * phone was given is taken, then any with the same key: a machine renews its certificate and keeps the key (the
 * desktop's rule, services/machines/key-pins.js). Every other ends the connection before a byte of a request is sent.
 * The certificate's names and days are not read: a machine's address moves, and a phone's clock can be wrong.
 */
internal class PinnedTrust(pin: Pin, private val learned: (Pin) -> Unit) : X509TrustManager {
  @Volatile var pin = pin
    private set

  override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
    val leaf = chain.firstOrNull() ?: throw CertificateException("No certificate")
    pin = pin.seen(leaf) ?: throw CertificateException("Another machine's certificate")
    learned(pin)
  }

  override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) = throw CertificateException("Serves nobody")

  override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
}

/** Trusts nobody: it reads the certificate it is shown, and the connection ends there. */
internal class OnlyLooks : X509TrustManager {
  /** Its fingerprint. */
  @Volatile var print: String? = null
    private set

  override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
    print = chain.firstOrNull()?.encoded?.toByteString()?.sha256()?.hex()
    throw CertificateException("Only looked at")
  }

  override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) = throw CertificateException("Serves nobody")

  override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
}
