import Foundation

/// Who answers where the pages its agents made are shown from: the web view that shows one makes its own connections, and
/// holds each to the pin of the machine that gave the page's address.
final class Pages {
  static let shared = Pages()
  private let lock = NSLock()
  private var pins: [String: Pin] = [:]

  /// `pin` nil: a name an authority vouches for, checked as any site's.
  func expect(_ origin: URL, _ pin: Pin?) { lock.withLock { pins["\(origin.host ?? "") \(origin.port ?? 443)"] = pin } }
  /// Nil where no machine of the phone's is known to be there.
  func pin(_ host: String, _ port: Int) -> Pin? { lock.withLock { pins["\(host) \(port)"] } }
}
