import XCTest

final class TransportTests: XCTestCase {
  struct Fixture: Decodable {
    let origin: String
    let fingerprint: String
    let spki: String

    func target(pin: String? = nil) -> PairTarget {
      PairTarget(origin: origin, fingerprint: pin ?? fingerprint, code: "TESTAPP2", name: "Simulator")
    }
  }

  private let transport = Transport()

  override func tearDown() {
    transport.shutdown()
    super.tearDown()
  }

  func testRejectsInvalidOriginsAndDiscovery() throws {
    for origin in ["http://localhost", "https://user@host", "https://host/a", "https://host?x",
                   "https://host#pair", "https://host:0", "https://host:65536", "https://host\\evil"] {
      let target = PairTarget(origin: origin, fingerprint: String(repeating: "a", count: 64),
                              code: "TESTAPP2", name: "Simulator")
      XCTAssertThrowsError(try target.validate())
    }
    for invalid in ["\"protocol\":0", "\"protocolLowest\":2", "\"protocol\":null", "\"protocol\":true"] {
      let data = Data("{\"id\":\"machine\",\(invalid)}".utf8)
      XCTAssertThrowsError(try Reply(status: 200, data: data).decode(Discovery.self))
    }
    let legacy = Reply(status: 200, data: Data("{\"id\":\"PC\"}".utf8))
    XCTAssertEqual(try legacy.decode(Discovery.self).id, "pc")
  }

  func testIdentityMustMatch() throws {
    let expected = Device(handle: "local", machineId: "pc", deviceId: "phone")
    func identity(_ who: String, _ id: String, _ device: String, _ scope: String) -> Identity {
      Identity(machine: .init(id: id), device: .init(id: device, scope: scope), token: nil, who: who)
    }
    try identity("device", "PC", "phone", "view").verify(expected)
    XCTAssertThrowsError(try identity("local", "pc", "phone", "full").verify(expected))
    XCTAssertThrowsError(try identity("device", "other", "phone", "full").verify(expected))
    XCTAssertThrowsError(try identity("device", "pc", "other", "view").verify(expected))
    XCTAssertThrowsError(try identity("device", "pc", "phone", "agent").verify(expected))
    let synthetic = "fdt_" + String(repeating: "A", count: 43)
    let claim = Identity(machine: .init(id: "pc"), device: .init(id: "phone", scope: "full"),
                         token: synthetic, who: nil)
    XCTAssertThrowsError(try claim.claimed(origin: URL(string: "https://localhost")!, spki: "p", machineId: "other"))
    XCTAssertTrue(Credential.containsToken(Data("Bearer \(synthetic)".utf8)))
    XCTAssertTrue(Credential.containsToken("Bearer \(synthetic)"))
    XCTAssertFalse(Credential.containsToken("ordinary reply"))
    let data = Data(repeating: 32, count: 65_537)
    XCTAssertThrowsError(try Reply(status: 200, data: data).decode(Identity.self)) { error in
      XCTAssertEqual(error as? TransportFailure, .overflow)
    }
  }

  func testOneOriginAndHeaders() throws {
    let credential = Credential(device: Device(handle: "h", machineId: "m", deviceId: "d"),
                                origin: URL(string: "https://localhost")!, spki: "", token: "")
    func build(_ path: String, method: String = "POST", tab: String? = nil, take: String? = nil) throws
      -> URLRequest
    {
      try APIRequest(method: method, path: path, tab: tab, take: take).build(for: credential)
    }
    for path in ["//other/api/a", "https://other/api/a", "/api/remote/claim", "/api/remote/%63laim",
                 "/api/a/../remote/claim", "/api/%2e%2e/x", "/api/foo#fragment", "/api/%252e%252e"] {
      XCTAssertThrowsError(try build(path))
    }
    let route = "/api/tabs/open"
    let bodyOnly = try APIRequest(method: "POST", path: route, body: #"{"take":true}"#).build(for: credential)
    XCTAssertNil(bodyOnly.value(forHTTPHeaderField: "x-filament-take"))
    XCTAssertEqual(bodyOnly.httpBody, Data(#"{"take":true}"#.utf8))
    let explicit = try build(route, tab: "tab-1", take: "chain-2")
    XCTAssertEqual(explicit.value(forHTTPHeaderField: "x-filament-tab"), "tab-1")
    XCTAssertEqual(explicit.value(forHTTPHeaderField: "x-filament-take"), "chain-2")
    XCTAssertNil(try build(route, tab: "t").value(forHTTPHeaderField: "x-filament-take"))
    XCTAssertThrowsError(try build(route, take: "chain"))
    XCTAssertThrowsError(try build(route, method: "GET", tab: "t", take: "chain"))
    for value in ["", "a b", "a\nb", "a\tb", "é", String(repeating: "a", count: 201)] {
      XCTAssertThrowsError(try build(route, tab: value))
      XCTAssertThrowsError(try build(route, tab: "t", take: value))
    }
    XCTAssertThrowsError(try build(route, tab: String(repeating: "a", count: 81)))
    let boolean = Data(#"{"method":"POST","path":"/api/tabs/open","tab":"t","take":true}"#.utf8)
    XCTAssertThrowsError(try JSONDecoder().decode(APIRequest.self, from: boolean))
  }

  func testGuardedTurn() throws {
    let credential = Credential(device: Device(handle: "h", machineId: "m", deviceId: "d"),
                                origin: URL(string: "https://localhost")!, spki: "", token: "")
    var turn = APIRequest(method: "guardedTurn", path: "/api/sessions/chat/turns", body: "{}", tab: "t")
    let request = try turn.build(for: credential)
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.value(forHTTPHeaderField: "x-filament-tab"), "t")
    XCTAssertEqual(request.value(forHTTPHeaderField: "x-filament-writer"), "held")
    XCTAssertEqual(request.value(forHTTPHeaderField: "x-filament-asks"), "none")
    XCTAssertNil(request.value(forHTTPHeaderField: "x-filament-take"))
    for path in ["/api/tabs/open", "/api/Sessions/chat/Turns", "/api/sessions/a%2Fb/turns"] {
      XCTAssertThrowsError(try APIRequest(method: "guardedTurn", path: path, body: "{}", tab: "t").build(for: credential))
    }
    for path in ["/api/runs/run/steer", "/api/sessions/chat/asks/ask/answer",
      "/api/sessions/chat/archive", "/api/sessions/chat/detach", "/api/sessions/chat/child", "/api/sessions/chat/fork", "/api/sessions/chat/switch",
      "/api/sessions/chat/move", "/api/sessions/chat/move/back", "/api/sessions/chat/btw",
      "/api/sessions/chat/rewind", "/api/sessions/chat/rewind/undo",
      "/api/sessions/chat/subagents/worker/message",
      "/api/sessions/chat/subagents/worker/stop",
      "/api/sessions/chat/subagents/worker/follow-up",
      "/api/sessions/chat/subagents/worker/send",
      "/api/sessions/chat/subagents/worker/apply",
      "/api/sessions/chat/subagents/worker/detach",
      "/api/sessions/chat/compact", "/api/sessions/chat/compactions/7/undo"] {
      let write = try APIRequest(method: "writerPost", path: path, body: "{}", tab: "t").build(for: credential)
      XCTAssertEqual(write.httpMethod, "POST")
      XCTAssertEqual(write.value(forHTTPHeaderField: "x-filament-writer"), "held")
      XCTAssertNil(write.value(forHTTPHeaderField: "x-filament-asks"))
    }
    for path in ["/api/sessions/chat/subagents/a%2Fb/apply", "/api/sessions/chat/compactions/x/undo", "/api/sessions/chat/turns", "/api/runs/a%2Fb/steer", "/api/runs/run/steer?take=true"] {
      XCTAssertThrowsError(try APIRequest(method: "writerPost", path: path, body: "{}", tab: "t").build(for: credential))
    }
    let recall = try APIRequest(method: "recallSteer", path: "/api/runs/run/steer/s1-abc", body: "{}", tab: "t").build(for: credential)
    XCTAssertEqual(recall.httpMethod, "DELETE")
    XCTAssertEqual(recall.value(forHTTPHeaderField: "x-filament-writer"), "held")
    XCTAssertThrowsError(try APIRequest(method: "recallSteer", path: turn.path, body: "{}", tab: "t").build(for: credential))
    let answer = try APIRequest(method: "cardTurn", path: turn.path,
      body: #"{"allow":false,"card":"call","sendId":"id","commands":false}"#, tab: "t").build(for: credential)
    XCTAssertEqual(answer.httpMethod, "POST")
    XCTAssertEqual(answer.value(forHTTPHeaderField: "x-filament-writer"), "held")
    XCTAssertNil(answer.value(forHTTPHeaderField: "x-filament-asks"))
    XCTAssertThrowsError(try APIRequest(method: "cardTurn", path: turn.path, body: "{}", tab: "t").build(for: credential))
    let patch = try APIRequest(method: "writerPatch", path: "/api/sessions/chat/settings", body: "{}", tab: "t").build(for: credential)
    XCTAssertEqual(patch.httpMethod, "PATCH")
    XCTAssertEqual(patch.value(forHTTPHeaderField: "x-filament-writer"), "held")
    XCTAssertNil(patch.value(forHTTPHeaderField: "x-filament-asks"))
    for path in [turn.path, "/api/settings", "/api/sessions/a%2Fb/settings", "/api/sessions/chat/settings?x"] {
      XCTAssertThrowsError(try APIRequest(method: "writerPatch", path: path, body: "{}", tab: "t").build(for: credential))
    }
    turn.take = "chat"
    XCTAssertThrowsError(try turn.build(for: credential))
    turn.take = nil
    turn.tab = nil
    XCTAssertThrowsError(try turn.build(for: credential))
    turn.tab = "t"
    turn.body = nil
    XCTAssertThrowsError(try turn.build(for: credential))
  }

  func testStreamBounds() throws {
    let cred = Credential(device: Device(handle: "h", machineId: "mac", deviceId: "phone"),
                          origin: URL(string: "https://localhost")!, spki: "", token: "")
    let term = try StreamSpec(kind: .terminal, terminal: "t123").build(for: cred)
    XCTAssertEqual(term.url?.absoluteString, "wss://localhost/api/terminal/t123/stream")
    for id in ["", "t", "../a", "t1?token=x", "t1\n", "t%2f", "t1#fragment"] {
      XCTAssertThrowsError(try StreamSpec(kind: .terminal, terminal: id).build(for: cred))
    }
    var decoder = EventDecoder()
    var messages = [String]()
    for byte in ": ping\r\ndata: café\r\ndata: next\r\n\r\n".utf8 {
      try decoder.feed(Data([byte])) { messages.append($0) }
    }
    XCTAssertEqual(messages, ["café\nnext"])
    var large = Data("data: ".utf8)
    large.append(Data(repeating: 65, count: 1024 * 1024 + 1))
    XCTAssertThrowsError(try decoder.feed(large) { _ in XCTFail("Oversize event") }) {
      XCTAssertEqual($0 as? TransportFailure, .overflow)
    }
    XCTAssertNoThrow(try Follow(op: "cast", key: "k", chain: "chat").text())
    XCTAssertThrowsError(try Follow(op: "cast", key: "k", chain: "").text())
    let paste = BrowserInput(kind: "text", text: "hello")
    XCTAssertNoThrow(try Follow(op: "input", key: "k", input: paste).text())
    XCTAssertThrowsError(try Follow(op: "stop", key: "k", input: paste).text())
    XCTAssertThrowsError(try Follow(op: "input", key: "k", input: BrowserInput(kind: "mouse")).text())
    XCTAssertThrowsError(try Follow(op: "input", key: "k").text())
    XCTAssertThrowsError(try Follow(op: "stop", key: "k k").text())
    XCTAssertThrowsError(try Follow(op: "follow", key: "k", run: "r", since: -1, words: true).text())
  }

  private func exerciseStreams(_ handle: String) async throws {
    let hello = expectation(description: "event stream hello")
    let turns = expectation(description: "split UTF-8 event")
    let closed = expectation(description: "cancelled events")
    let stream = StreamSpec(kind: .events, tab: "test+tab", only: ["turns"])
    try await transport.open(handle, id: "events", stream: stream) { event in
      switch event {
      case .open: break
      case .message(let body):
        if body.contains("hello") { hello.fulfill() }
        if body.contains("turns") && body.contains("café") { turns.fulfill() }
      case .closed(let reason):
        XCTAssertEqual(reason, .cancel)
        closed.fulfill()
      }
    }
    await fulfillment(of: [hello, turns], timeout: 5, enforceOrder: true)
    transport.cancel("events")
    await fulfillment(of: [closed], timeout: 5)

    let frames = ["hello", "words", "round-start", "ended", "end"].map { expectation(description: $0) }
    let stopped = expectation(description: "cancelled socket")
    try await transport.open(handle, id: "runs", stream: StreamSpec(kind: .runs)) { event in
      switch event {
      case .open: break
      case .closed(let reason):
        XCTAssertEqual(reason, .cancel)
        stopped.fulfill()
      case .message(let text):
        guard let frame = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
          frame["key"] as? String == "k" else { return XCTFail("Invalid frame") }
        if frame["end"] as? Bool == true { return frames[4].fulfill() }
        let data = frame["data"] as? [String: Any]
        switch data?["type"] as? String {
        case "hello": frames[0].fulfill()
        case "words":
          XCTAssertEqual((data?["blocks"] as? [[String: String]])?.first?["text"], "sample")
          frames[1].fulfill()
        case "round-start":
          XCTAssertEqual(data?["n"] as? Int, 10)
          frames[2].fulfill()
        case "ended": frames[3].fulfill()
        default: XCTFail("Unexpected run event")
        }
      }
    }
    try await transport.send("runs", frame: Follow(op: "follow", key: "k", run: "r", since: 9, words: true))
    await fulfillment(of: frames, timeout: 5, enforceOrder: true)
    try await transport.send("runs", frame: Follow(op: "stop", key: "k"))
    transport.cancel("runs")
    await fulfillment(of: [stopped], timeout: 5)
  }

  func testLoopback() async throws {
    guard Bundle.main.bundleIdentifier == "com.filamentdev.test.TransportHost" else {
      return XCTFail("Keychain tests require the isolated simulator host")
    }
    let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "Fixture", withExtension: "json"))
    let fixture = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
    let store = DeviceStore()
    try store.save([:])
    defer { try? store.save([:]) }

    do {
      _ = try await transport.pair(fixture.target(pin: String(repeating: "0", count: 64)))
      XCTFail("Wrong leaf accepted")
    } catch TransportFailure.trust {}

    let first = try await transport.pair(fixture.target())
    let persisted = try await Transport().devices()
    XCTAssertEqual(persisted.map(\.handle), [first.handle])
    let key = try XCTUnwrap(store.load()[first.handle]?.spki)
    XCTAssertEqual(key, fixture.spki.replacingOccurrences(of: ":", with: "").lowercased())
    let marker = URL.applicationSupportDirectory.appendingPathComponent("FilamentTransport.install")
    try FileManager.default.removeItem(at: marker)
    XCTAssertTrue(try store.load().isEmpty)

    let paired = try await transport.pair(fixture.target())
    func request(_ path: String, post: Bool = false) async throws -> Reply {
      try await transport.request(paired.handle, id: "http",
        request: APIRequest(method: post ? "POST" : "GET", path: path, body: post ? "{}" : nil))
    }
    do {
      _ = try await request("/api/test/redirect")
      XCTFail("Redirect accepted")
    } catch TransportFailure.denied {}

    _ = try await request("/api/test/view", post: true)
    let me = try await request("/api/remote/me")
    XCTAssertEqual(try me.decode(Identity.self).device.scope, "view")
    let closed = expectation(description: "sign-out closes both streams")
    closed.expectedFulfillmentCount = 2
    for stream in [StreamSpec(kind: .events, tab: "tab"), StreamSpec(kind: .runs)] {
      try await transport.open(paired.handle, id: stream.kind.rawValue, stream: stream) { event in
        if case .closed = event { closed.fulfill() }
      }
    }
    let signOut = try await request("/api/remote/sign-out", post: true)
    XCTAssertEqual(signOut.status, 200)
    await fulfillment(of: [closed], timeout: 5)
    XCTAssertTrue(try store.load().isEmpty)
    do {
      _ = try await request("/api/remote/me")
      XCTFail("Signed-out handle reused")
    } catch TransportFailure.denied {}

    let renewed = try await transport.pair(fixture.target())
    func pinned(_ path: String, post: Bool = false) async throws -> Reply {
      try await transport.request(renewed.handle, id: "pinned",
        request: APIRequest(method: post ? "POST" : "GET", path: path, body: post ? "{}" : nil))
    }
    let rotation = try await pinned("/api/test/renew", post: true)
    XCTAssertEqual(rotation.status, 200)
    let after = try await pinned("/api/remote/me")
    XCTAssertEqual(after.status, 200)
    try await exerciseStreams(renewed.handle)
    let replaced = try await pinned("/api/test/replace", post: true)
    XCTAssertEqual(replaced.status, 200)
    do {
      _ = try await pinned("/api/remote/me")
      XCTFail("Replacement accepted")
    } catch TransportFailure.trust {}
    for stream in [StreamSpec(kind: .events, tab: "t"), StreamSpec(kind: .runs)] {
      do {
        try await transport.open(renewed.handle, id: "blocked", stream: stream) { event in
          guard case .closed(.trust) = event else { return XCTFail("Untrusted stream event") }
        }
        XCTFail("Untrusted stream opened")
      } catch TransportFailure.trust {}
    }
    try await transport.forget(renewed.handle)
    XCTAssertTrue(try store.load().isEmpty)
  }
}
