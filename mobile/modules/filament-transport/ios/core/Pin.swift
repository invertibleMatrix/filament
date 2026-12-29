import CryptoKit
import Foundation
import Security

/// Why something did not happen: `reason` is what the app goes by, the message is for a log.
struct Fault: Error {
  let reason: String
  let message: String
  init(_ reason: String, _ message: String) {
    self.reason = reason
    self.message = message
  }
}

func sha256(_ bytes: Data) -> String { SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined() }

/// Who a machine is on a network: the certificate it said it has as it was paired, and that certificate's own key.
/// SHA-256 each, in hex.
struct Pin: Codable, Equatable {
  let cert: String
  var key: String?

  /// A fingerprint as a person or a machine writes it: with colons or spaces, in either case.
  static func print(of text: String) throws -> String {
    let print = text.filter { $0 != ":" && !$0.isWhitespace }.lowercased()
    guard print.utf8.count == 64, print.allSatisfy(\.isHexDigit) else { throw Fault("invalid", "That is no certificate's fingerprint") }
    return print
  }

  /// The pin as it stands once a machine showed its certificate; nil where that is another machine's. No authority
  /// vouches for the one it serves on a network, so the one whose fingerprint the phone was given is taken, then any
  /// with the same key: a machine renews its certificate and keeps the key (the desktop's rule,
  /// services/machines/key-pins.js). Its names and days are not read: a machine's address moves, and a phone's clock can
  /// be wrong.
  func seen(_ trust: SecTrust) -> Pin? {
    guard let leaf = Pin.leaf(trust) else { return nil }
    let shown = Pin.key(of: leaf)
    if let key { return key == shown ? self : nil }
    return sha256(SecCertificateCopyData(leaf) as Data) == cert ? Pin(cert: cert, key: shown) : nil
  }

  static func leaf(_ trust: SecTrust) -> SecCertificate? { (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first }

  /// What a P-256 key begins with in a certificate. The system hands over the key's point without it.
  private static let p256 = Data([
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
  ])
  private static func key(of leaf: SecCertificate) -> String? {
    guard let key = SecCertificateCopyKey(leaf), let point = SecKeyCopyExternalRepresentation(key, nil) as Data?,
      let kind = SecKeyCopyAttributes(key) as? [CFString: Any], kind[kSecAttrKeyType] as? String == kSecAttrKeyTypeECSECPrimeRandom as String, point.count == 65
    else { return nil }
    return sha256(p256 + point)
  }
}
