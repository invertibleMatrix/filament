import Foundation

enum StreamEvent {
  case open
  case message(String)
  case closed(TransportFailure)
}

struct StreamSpec: Decodable {
  enum Kind: String, Decodable { case events, runs, terminal }
  let kind: Kind
  var tab: String?
  var only: [String]?
  var terminal: String?

  func build(for credential: Credential) throws -> URLRequest {
    switch kind {
    case .events:
      guard let tab else { throw TransportFailure.denied }
      var components = URLComponents()
      components.path = "/api/events"
      var query = [URLQueryItem(name: "tab", value: try APIRequest.header(tab, limit: 80))]
      if let only {
        guard only.count <= 256, !only.contains(where: { $0.contains(",") }) else {
          throw TransportFailure.denied
        }
        let names = try only.map { try identifier($0, limit: 64) }
        query.append(URLQueryItem(name: "only", value: names.joined(separator: ",")))
      }
      components.queryItems = query
      guard let path = components.string?.replacingOccurrences(of: "+", with: "%2B") else {
        throw TransportFailure.denied
      }
      var request = try APIRequest(method: "GET", path: path).build(for: credential)
      request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
      return request
    case .runs, .terminal:
      var path = "/api/runs/socket"
      if kind == .terminal {
        guard let terminal, terminal.range(of: #"\At[a-z0-9]{1,63}\z"#, options: .regularExpression) != nil
        else { throw TransportFailure.denied }
        path = "/api/terminal/\(terminal)/stream"
      }
      var request = try APIRequest(method: "GET", path: path).build(for: credential)
      guard let source = request.url, var parts = URLComponents(url: source, resolvingAgainstBaseURL: true)
      else { throw TransportFailure.denied }
      parts.scheme = "wss"
      guard let url = parts.url else { throw TransportFailure.denied }
      request.url = url
      return request
    }
  }
}

struct BrowserInput: Codable {
  let kind: String
  var type: String?
  var text: String?
  var x: Int?
  var y: Int?
  var button: String?
  var buttons: Int?
  var clickCount: Int?
  var deltaX: Int?
  var deltaY: Int?
  var key: String?
  var code: String?
  var windowsVirtualKeyCode: Int?

  func valid() -> Bool {
    switch kind {
    case "text":
      return (1...10000).contains(text?.utf16.count ?? 0)
    case "key":
      guard type == "keyDown" || type == "keyUp", let key, let code, let windowsVirtualKeyCode else { return false }
      return (1...32).contains(key.utf16.count) && (1...32).contains(code.utf16.count) &&
        (0...255).contains(windowsVirtualKeyCode) && (text?.utf16.count ?? 0) <= 4
    case "mouse":
      guard let type, ["mousePressed", "mouseReleased", "mouseWheel"].contains(type),
            let x, let y, (0...4096).contains(x), (0...4096).contains(y),
            button == "left" || button == "none", let buttons, (0...1).contains(buttons),
            let clickCount, (0...1).contains(clickCount) else { return false }
      return (-10000...10000).contains(deltaX ?? 0) && (-10000...10000).contains(deltaY ?? 0)
    default:
      return false
    }
  }
}

struct Follow: Codable {
  static let frameLimit = 4 * 1024 * 1024
  let op: String
  let key: String
  var run: String?
  var since: Int?
  var words: Bool?
  var chain: String?
  var input: BrowserInput?

  func text() throws -> String {
    _ = try identifier(key, limit: 64)
    guard op == "cast" || chain == nil, op == "input" || input == nil else { throw TransportFailure.denied }
    switch op {
    case "cast":
      guard let chain, run == nil, since == nil, words == nil else { throw TransportFailure.denied }
      _ = try identifier(chain, limit: 100)
    case "input":
      guard input?.valid() == true, run == nil, since == nil, words == nil else { throw TransportFailure.denied }
    case "stop":
      guard run == nil, since == nil, words == nil else { throw TransportFailure.denied }
    case "follow":
      guard let run, let since, (0..<9_007_199_254_740_991).contains(since), words != nil else {
        throw TransportFailure.denied
      }
      _ = try identifier(run)
    default:
      throw TransportFailure.denied
    }
    let data = try JSONEncoder().encode(self)
    guard data.count < 65536 else { throw TransportFailure.overflow }
    return String(decoding: data, as: UTF8.self)
  }
}

// Split on wire bytes so a UTF-8 character or CRLF can span URLSession deliveries.
struct EventDecoder {
  static let limit = 1024 * 1024
  private var line: [UInt8] = []
  private var event: [UInt8] = []
  private var skipLF = false

  mutating func feed(_ bytes: Data, emit: (String) throws -> Void) throws {
    for byte in bytes {
      let continuation = skipLF && byte == 10
      skipLF = byte == 13
      if continuation { continue }
      if byte != 10 && byte != 13 {
        guard line.count + event.count < Self.limit + 6 else { throw TransportFailure.overflow }
        line.append(byte)
        continue
      }
      if line.isEmpty {
        if !event.isEmpty {
          guard let body = String(bytes: event, encoding: .utf8) else { throw TransportFailure.denied }
          try emit(body)
          event.removeAll(keepingCapacity: true)
        }
      } else if line.starts(with: "data:".utf8) {
        let value = line.dropFirst(line.dropFirst(5).first == 32 ? 6 : 5)
        if !event.isEmpty { event.append(10) }
        guard value.count <= Self.limit - event.count else { throw TransportFailure.overflow }
        event.append(contentsOf: value)
      }
      line.removeAll(keepingCapacity: true)
    }
  }
}
