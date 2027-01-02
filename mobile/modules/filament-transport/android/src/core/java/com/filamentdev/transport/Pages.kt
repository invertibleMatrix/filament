package com.filamentdev.transport

import java.util.concurrent.ConcurrentHashMap
import okhttp3.HttpUrl

/**
 * Who answers where the pages its agents made are shown from: the web view that shows one makes its own connections, and
 * holds each to the pin of the machine that gave the page's address.
 */
internal object Pages {
  private val pins = ConcurrentHashMap<String, Pin>()

  /** `pin` null: a name an authority vouches for, checked as any site's. */
  fun expect(origin: HttpUrl, pin: Pin?) {
    val name = "${origin.host} ${origin.port}"
    if (pin == null) pins.remove(name) else pins[name] = pin
  }
  /** Null where no machine of the phone's is known to be there. */
  fun pin(host: String, port: Int): Pin? = pins["$host $port"]
}
