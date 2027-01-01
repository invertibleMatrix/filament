import CryptoKit
import Foundation
import Network

/// The most one piece holds, sealed, and how long a home may take to answer.
private let pieceMost = 16 * 1024
private let tag = 16
private let answerLimit = 10
/// The most connections one port here has at once. The door holds 32 of a phone's, and lets its oldest go for more.
private let passagesMost = 24

/// Where a home lets this phone in from anywhere, as the app writes it: "line://host:port". Nil for any other address.
func lineTo(_ text: String) throws -> NWEndpoint? {
  guard text.hasPrefix("line:") else { return nil }
  guard let parts = URLComponents(string: text), let host = parts.host, !host.isEmpty, let port = parts.port.flatMap(UInt16.init(exactly:)).flatMap(NWEndpoint.Port.init(rawValue:)), port != 0,
    parts.user == nil, parts.password == nil, parts.path.isEmpty, parts.query == nil, parts.fragment == nil
  else { throw Fault("invalid", "That is no machine's address") }
  return .hostPort(host: .init(host), port: port)
}

/// What this phone and a machine prove to each other at its home's door (the computer's services/link/phone.js): a
/// secret both make of the pairing's token, which only says who calls. What goes inside is the machine's own https.
private struct Words {
  private static let name = "filament phone line 1"
  let secret: SymmetricKey
  let mine = Data((0..<16).map { _ in UInt8.random(in: .min ... .max) })

  init(token: String) {
    let kept = SymmetricKey(data: Data(sha256(Data(token.utf8)).utf8))
    secret = SymmetricKey(data: Data(HMAC<SHA256>.authenticationCode(for: Data("filament device\nphone line".utf8), using: kept)))
  }

  private static func says(_ who: String, _ once: Data) -> Data { Data("\(name) \(who)\n".utf8) + once }
  var knock: Data { mine + Data(HMAC<SHA256>.authenticationCode(for: Words.says("phone", mine), using: secret)) }

  /// What each side seals with, where the door's answer proves it is the machine's; else nil.
  func keys(_ answer: Data) -> (phone: SymmetricKey, door: SymmetricKey)? {
    let once = mine + answer.prefix(16)
    guard HMAC<SHA256>.isValidAuthenticationCode(answer.dropFirst(16), authenticating: Words.says("door", once), using: secret) else { return nil }
    let key = { (who: String) in HKDF<SHA256>.deriveKey(inputKeyMaterial: secret, salt: once, info: Data("\(Words.name) \(who)".utf8), outputByteCount: 32) }
    return (key("phone"), key("door"))
  }
}

/// One side's pieces, each in its place.
private struct Pieces {
  let key: SymmetricKey
  private var at: UInt64 = 0

  init(_ key: SymmetricKey) { self.key = key }

  private mutating func nonce() throws -> AES.GCM.Nonce {
    defer { at += 1 }
    return try AES.GCM.Nonce(data: Data(count: 4) + withUnsafeBytes(of: at.bigEndian) { Data($0) })
  }
  mutating func seal(_ piece: Data) throws -> Data {
    let head = withUnsafeBytes(of: UInt32(piece.count + tag).bigEndian) { Data($0) }
    let box = try AES.GCM.seal(piece, using: key, nonce: nonce(), authenticating: head)
    return head + box.ciphertext + box.tag
  }
  mutating func open(_ sealed: Data, _ head: Data) throws -> Data {
    try AES.GCM.open(AES.GCM.SealedBox(nonce: nonce(), ciphertext: sealed.dropLast(tag), tag: sealed.suffix(tag)), using: key, authenticating: head)
  }
}

/// A port of this phone's own loopback that leads to a machine from anywhere, so that it is asked there as at any other
/// address of its: each connection to the port goes on to the home's door by one of its own. Used from one queue.
final class Gate {
  private let listener: NWListener
  private let work = DispatchQueue(label: "filament.gate", qos: .userInitiated)
  /// What goes through now. Kept on `work`.
  private final class Through { var now: [ObjectIdentifier: Passage] = [:] }
  private let through = Through()
  let origin: URL
  /// Whether it takes connections still: the system may have taken its port back.
  var stands: Bool { if case .ready = listener.state { true } else { false } }

  /// `pages`: it leads to where the machine shows what its agents made, and not to the machine itself.
  init(to home: NWEndpoint, token: String, pages: Bool = false) throws {
    let here = NWParameters.tcp
    here.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
    guard let listener = try? NWListener(using: here) else { throw Fault("unreachable", "No port here for it") }
    let stands = DispatchSemaphore(value: 0)
    listener.stateUpdateHandler = { state in
      switch state {
      case .ready, .failed, .cancelled: stands.signal()
      default: break
      }
    }
    listener.newConnectionHandler = { [work, through, weak listener] near in
      guard through.now.count < passagesMost else { return near.cancel() }
      let one = Passage(near, home, Words(token: token), says: "{\"near\":\(listener?.port?.rawValue ?? 0)\(pages ? ",\"art\":1" : "")}", on: work) { through.now.removeValue(forKey: $0) }
      through.now[ObjectIdentifier(one)] = one
      one.begin()
    }
    listener.start(queue: work)
    guard stands.wait(timeout: .now() + 2) == .success, let port = listener.port, port != .any, let origin = URL(string: "https://127.0.0.1:\(port.rawValue)") else {
      listener.cancel()
      throw Fault("unreachable", "No port here for it")
    }
    self.listener = listener
    self.origin = origin
  }

  /// It takes no more; what goes through goes on.
  func close() { listener.cancel() }
  /// What goes through is over; its port stays, for whoever asks at it again.
  func cut() { work.async { [through] in through.now.values.forEach { $0.stop() } } }
}

/// One connection through a gate. It is over with either end.
private final class Passage {
  private let near: NWConnection
  private let far: NWConnection
  private let words: Words
  /// What the door hears first: where this leads.
  private let says: String
  private let work: DispatchQueue
  private var over: ((ObjectIdentifier) -> Void)?
  private var ended = 0

  init(_ near: NWConnection, _ home: NWEndpoint, _ words: Words, says: String, on work: DispatchQueue, over: @escaping (ObjectIdentifier) -> Void) {
    let tcp = NWProtocolTCP.Options()
    tcp.connectionTimeout = answerLimit
    tcp.noDelay = true
    tcp.enableKeepalive = true
    tcp.keepaliveIdle = 30
    (self.near, far, self.words, self.says, self.work, self.over) = (near, NWConnection(to: home, using: NWParameters(tls: nil, tcp: tcp)), words, says, work, over)
  }

  func stop() {
    near.forceCancel()
    far.forceCancel()
    finish()
  }
  /// Nothing holds it from here on but what is still on its way.
  private func finish() {
    (near.stateUpdateHandler, far.stateUpdateHandler) = (nil, nil)
    over?(ObjectIdentifier(self))
    over = nil
  }

  func begin() {
    far.stateUpdateHandler = { [self] state in
      switch state {
      case .ready: knock()
      // Nobody is there now: whoever asked hears so at once, and not as a better network comes.
      case .waiting, .failed: stop()
      default: break
      }
    }
    near.stateUpdateHandler = { [self] state in if case .failed = state { stop() } }
    near.start(queue: work)
    far.start(queue: work)
  }

  private func knock() {
    let late = DispatchWorkItem { [self] in stop() }
    work.asyncAfter(deadline: .now() + .seconds(answerLimit), execute: late)
    far.send(content: words.knock, completion: .contentProcessed { _ in })
    far.receive(minimumIncompleteLength: 48, maximumLength: 48) { [self] answer, _, _, _ in
      late.cancel()
      guard let answer, answer.count == 48, let keys = words.keys(answer) else { return stop() }
      var out = Pieces(keys.phone)
      guard let first = try? out.seal(Data(says.utf8)) else { return stop() }
      far.send(content: first, completion: .contentProcessed { _ in })
      goes(out)
      comes(Pieces(keys.door))
    }
  }

  /// From the phone to its machine.
  private func goes(_ pieces: Pieces) {
    near.receive(minimumIncompleteLength: 1, maximumLength: pieceMost) { [self] bytes, _, last, fault in
      var pieces = pieces
      guard fault == nil else { return stop() }
      if let bytes, !bytes.isEmpty {
        guard let sealed = try? pieces.seal(bytes) else { return stop() }
        return far.send(content: sealed, completion: .contentProcessed { [self] fault in
          if fault != nil { stop() } else if last { end(far) } else { goes(pieces) }
        })
      }
      if last { end(far) } else { goes(pieces) }
    }
  }

  /// From the machine to the phone.
  private func comes(_ pieces: Pieces) {
    far.receive(minimumIncompleteLength: 4, maximumLength: 4) { [self] head, _, last, _ in
      guard let head, head.count == 4 else { return last && head?.isEmpty != false ? end(near) : stop() }
      let size = head.reduce(0) { $0 << 8 | Int($1) }
      guard size > tag, size <= pieceMost + tag else { return stop() }
      far.receive(minimumIncompleteLength: size, maximumLength: size) { [self] sealed, _, _, _ in
        var pieces = pieces
        guard let sealed, sealed.count == size, let piece = try? pieces.open(sealed, head) else { return stop() }
        near.send(content: piece, completion: .contentProcessed { [self] fault in if fault == nil { comes(pieces) } else { stop() } })
      }
    }
  }

  /// One way is over: its end is passed on, and with the second both are let go.
  private func end(_ to: NWConnection) {
    to.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { [self] _ in
      ended += 1
      guard ended == 2 else { return }
      near.cancel()
      far.cancel()
      finish()
    })
  }
}
