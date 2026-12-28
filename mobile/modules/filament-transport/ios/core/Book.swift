import Foundation

/// Where a machine answers, whole: https, a host and a port.
func origin(of text: String) throws -> URL {
  guard let parts = URLComponents(string: text), parts.scheme == "https", let host = parts.host, !host.isEmpty, parts.user == nil, parts.password == nil,
    parts.path.isEmpty || parts.path == "/", parts.query == nil, parts.fragment == nil, let url = parts.url
  else { throw Fault("invalid", "That is no machine's address") }
  return url
}

/// A name on the person's tailnet: an authority vouches for its certificate, and it is checked as any site's.
func isVouched(_ origin: URL) -> Bool { origin.host?.lowercased().hasSuffix(".ts.net") == true }

/// A machine this phone is paired with. `sealed` is its device token, as only this phone opens it.
struct Machine: Codable, Equatable {
  let id: String
  let device: String
  let scope: String
  let name: String
  var origins: [String]
  var pin: Pin?
  var sealed = Data()

  /// What a sealed token is of: moved to another machine's row, it opens no more.
  var about: Data { Data("\(id) \(device)".utf8) }
}

/// Where the machines are written down.
protocol Shelf {
  func read() throws -> Data?
  func write(_ bytes: Data) throws
}

/// The phone's own key.
protocol Seal {
  func close(_ words: Data, about: Data) throws -> Data
  func open(_ sealed: Data, about: Data) throws -> Data
}

/// The machines this phone is paired with. Their tokens alone are sealed, so where the phone lost its key the machines
/// are still named, each to be paired again, and a new pairing can be written beside them. Used from one queue.
final class Book {
  private let shelf: Shelf
  private let seal: Seal
  private var rows: [Machine]?
  private var tokens: [Data: String] = [:]

  init(_ shelf: Shelf, _ seal: Seal) {
    self.shelf = shelf
    self.seal = seal
  }

  func all() throws -> [Machine] {
    if let rows { return rows }
    let bytes: Data?
    do { bytes = try shelf.read() } catch { throw Fault("locked", "The phone cannot read its machines") }
    // Where nothing in it can be read, the machines are paired again.
    let read = bytes.flatMap { try? JSONDecoder().decode([Machine].self, from: $0) } ?? []
    rows = read
    return read
  }

  func get(_ id: String) throws -> Machine {
    guard let machine = try all().first(where: { $0.id == id }) else { throw Fault("unknown", "This phone is not paired with that machine") }
    return machine
  }

  /// Nil where the phone cannot open it now: it is asked again each time, as a key can be out of reach for a moment.
  func token(_ machine: Machine) -> String? {
    if let token = tokens[machine.sealed] { return token }
    guard let words = try? seal.open(machine.sealed, about: machine.about) else { return nil }
    let token = String(decoding: words, as: UTF8.self)
    tokens[machine.sealed] = token
    return token
  }

  func seal(_ machine: Machine, _ token: String) throws -> Machine {
    var machine = machine
    machine.sealed = try seal.close(Data(token.utf8), about: machine.about)
    return machine
  }

  func put(_ machine: Machine) throws {
    var next = try all()
    if let at = next.firstIndex(where: { $0.id == machine.id }) { next[at] = machine } else { next.append(machine) }
    try write(next)
  }

  func drop(_ id: String) throws { try write(all().filter { $0.id != id }) }

  /// A certificate's key, where a machine with it showed one.
  func known(_ pin: Pin) -> Pin { (try? all())?.compactMap(\.pin).first { $0.cert == pin.cert && $0.key != nil } ?? pin }

  /// A machine's key, seen as its certificate was: from now on the key is who it is. One that cannot be written down now
  /// is told again.
  func learn(_ pin: Pin) {
    guard var machine = try? all().first(where: { $0.pin == Pin(cert: pin.cert, key: nil) }) else { return }
    machine.pin = pin
    try? put(machine)
  }

  private func write(_ next: [Machine]) throws {
    do { try shelf.write(JSONEncoder().encode(next)) } catch { throw Fault("unsaved", "The phone could not write its machines down") }
    rows = next
  }
}
