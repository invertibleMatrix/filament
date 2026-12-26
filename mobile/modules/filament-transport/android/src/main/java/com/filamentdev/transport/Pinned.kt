package com.filamentdev.transport

import java.io.IOException
import java.net.InetAddress
import java.net.Proxy
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.security.interfaces.ECPublicKey
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager
import okhttp3.ConnectionPool
import okhttp3.CookieJar
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okio.ByteString.Companion.toByteString
import org.json.JSONObject

internal class Reply(val status: Int, val body: String) {
  fun identity(): JSONObject {
    ensure(status == 200)
    return JSONObject(body)
  }
}

internal fun HttpUrl.loopback() = host == "localhost" || host == "::1" || host == "127.0.0.1"

internal object LanDns : Dns {
  override fun lookup(hostname: String): List<InetAddress> {
    val addresses = InetAddress.getAllByName(hostname).filter {
      when {
        hostname == "localhost" -> it.isLoopbackAddress
        it.isLoopbackAddress -> hostname == "127.0.0.1" || hostname == "::1"
        it.isSiteLocalAddress || it.isLinkLocalAddress -> true
        else -> it.address.size == 16 && (it.address[0].toInt() and 0xfe) == 0xfc
      }
    }
    ensure(addresses.isNotEmpty())
    return addresses
  }
}

// A new TLS context per operation prevents session resumption across pins or origins.
internal class Pinned(
  private val origin: HttpUrl,
  private val expected: String,
  private val pairing: Boolean = false
) : X509TrustManager {
  @Volatile private var verifiedKey: String? = null
  val spki: String get() = verifiedKey ?: throw Failure("trust")

  override fun getAcceptedIssuers() = emptyArray<X509Certificate>()

  override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {
    throw CertificateException()
  }

  override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
    val leaf = chain.firstOrNull() ?: throw CertificateException()
    try {
      val publicKey = leaf.publicKey as? ECPublicKey ?: throw CertificateException()
      val key = publicKey.encoded.toByteString().sha256().hex()
      val actual = if (pairing) leaf.encoded.toByteString().sha256().hex() else key
      if (actual != expected || publicKey.params.curve.field.fieldSize != 256 ||
        leaf.basicConstraints >= 0 || leaf.extendedKeyUsage?.contains("1.3.6.1.5.5.7.3.1") != true ||
        leaf.keyUsage?.firstOrNull() != true
      ) throw CertificateException()
      leaf.checkValidity()
      leaf.verify(publicKey)
      verifiedKey = key
    } catch (_: Exception) {
      throw CertificateException()
    }
  }

  val factory = SSLContext.getInstance("TLS").apply {
    init(null, arrayOf(this@Pinned), null)
  }.socketFactory

  fun client(stream: Boolean): OkHttpClient {
    val sent = AtomicBoolean()
    return OkHttpClient.Builder()
      .sslSocketFactory(factory, this)
      .dns(LanDns)
      .proxy(Proxy.NO_PROXY)
      .cookieJar(CookieJar.NO_COOKIES)
      .protocols(listOf(Protocol.HTTP_1_1))
      .connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
      .followRedirects(false)
      .followSslRedirects(false)
      .retryOnConnectionFailure(false)
      .callTimeout(if (stream) 0L else 30L, TimeUnit.SECONDS)
      .readTimeout(if (stream) 90L else 30L, TimeUnit.SECONDS)
      .addNetworkInterceptor { chain ->
        val url = chain.request().url
        // Prevent response-driven follow-ups too (for example 503 with Retry-After: 0).
        if (!sent.compareAndSet(false, true) || !url.isHttps || url.host != origin.host ||
          url.port != origin.port || verifiedKey == null
        ) throw IOException()
        chain.proceed(chain.request())
      }
      .build()
  }

  fun exchange(request: Request, limit: Int, bind: (() -> Unit) -> Unit): Reply {
    val call = client(false).newCall(request)
    bind(call::cancel)
    return call.execute().use { response ->
      ensure(response.code !in 300..399)
      val body = response.body ?: throw Failure()
      ensure(body.contentLength() <= limit, "overflow")
      val source = body.source()
      ensure(!source.request(limit.toLong() + 1), "overflow")
      Reply(response.code, source.readByteArray().utf8())
    }
  }
}
