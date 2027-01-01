// The connection's iPhone core, against the test machine beside (../host.mjs): what jvm/TransportTest.kt asks of
// Android's, asked again, as the system's own connections behave otherwise. swift.mjs runs it on a Mac.
import CryptoKit
import VideoToolbox
import XCTest

@testable import FilamentTransport

private let env = ProcessInfo.processInfo.environment
private let at = env["FILAMENT_HOST"]!
private let anywhere = env["FILAMENT_LINE"]!
private let shown = env["FILAMENT_PAGES"]!
private func tell(_ what: String) -> String { try! String(contentsOf: URL(string: env["FILAMENT_TOLD"]! + what)!, encoding: .utf8) }
private func count(_ what: String) -> Int { (try! JSONSerialization.jsonObject(with: Data(tell("/counts").utf8)) as! [String: Int])[what] ?? 0 }
private func print() -> String { tell("/print").replacingOccurrences(of: "\"", with: "") }
/// Its certificate's print as a pin has it.
private func pinned() -> String { print().replacingOccurrences(of: ":", with: "").lowercased() }

/// A phone: its key, which it can lose, and its shelf, which can be full.
private final class Phone: Shelf, Seal {
  var key = SymmetricKey(size: .bits256)
  var kept: Data?
  var full = false
  let files = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  private let lock = NSCondition()
  private var said: [[String: Any]] = []
  private(set) lazy var transport = start()

  func read() -> Data? { kept }
  func write(_ bytes: Data) throws { if full { throw Fault("full", "No room") } else { kept = bytes } }
  func close(_ words: Data, about: Data) throws -> Data { try AES.GCM.seal(words, using: key, authenticating: about).combined! }
  func open(_ sealed: Data, about: Data) throws -> Data { try AES.GCM.open(AES.GCM.SealedBox(combined: sealed), using: key, authenticating: about) }

  private func start() -> Transport {
    Transport(book: Book(self, self), files: files) { said in
      self.lock.lock()
      self.said.append(said)
      self.lock.signal()
      self.lock.unlock()
    }
  }
  func restart() {
    transport.close()
    transport = start()
  }

  func next() -> [String: Any] {
    lock.lock()
    defer { lock.unlock() }
    let by = Date(timeIntervalSinceNow: 20)
    while said.isEmpty { if !lock.wait(until: by) { return ["end": "nothing was heard"] } }
    return said.removeFirst()
  }

  func wait<T>(_ ask: (String, @escaping (Result<T, Fault>) -> Void) -> Void) throws -> T {
    let done = DispatchSemaphore(value: 0)
    var end: Result<T, Fault>?
    ask(UUID().uuidString) {
      XCTAssertNil(end.flatMap { try? $0.get() }, "A call ended twice")
      end = $0
      done.signal()
    }
    XCTAssertEqual(done.wait(timeout: .now() + 30), .success)
    return try end!.get()
  }
  func pair(_ target: Target, code: String = "TESTAPP2") throws -> Paired { try wait { transport.pair($0, target, code: code, name: "Test phone", $1) } }
  func paired(_ target: Target) throws -> Machine {
    guard case .machine(let machine) = try pair(target) else { throw Fault("refused", "") }
    return machine
  }
  func ask(_ machine: Machine, _ ask: Ask) throws -> Reply { try wait { transport.request($0, machine.id, ask, $1) } }
  func get(_ machine: Machine, _ path: String, file: Bool = false) throws -> Reply { try ask(machine, Ask(origin: at, path: path, file: file)) }
  func post(_ machine: Machine, _ path: String, headers: [String: String] = [:]) throws -> Reply { try ask(machine, Ask(origin: at, method: "POST", path: path, headers: headers, body: "{}")) }
  func page(_ machine: Machine, _ page: String, from: String = at) throws -> (URL?, Int) { try wait { transport.page($0, machine.id, origin: from, page, $1) } }
  func machines() throws -> [(Machine, Bool)] { try wait { transport.machines($1) } }
  func keep(_ machine: Machine, _ origins: [String], _ print: String?) throws -> Machine { try wait { (_, done: @escaping (Result<(Machine, Bool), Fault>) -> Void) in transport.keep(machine.id, origins: origins, print: print, done) }.0 }
}

private func why(_ what: () throws -> Void) -> String {
  do { try what() } catch { return (error as? Fault)?.reason ?? "\(error)" }
  return "nothing"
}

final class TransportTests: XCTestCase {
  private var phone: Phone!
  private var machine: Machine!
  private var target: Target { Target(origin: at, print: print()) }

  override func setUpWithError() throws {
    _ = tell("/revoke")
    phone = Phone()
    machine = try phone.paired(target)
    _ = tell("/fresh")
  }
  override func tearDown() { phone.transport.close() }

  func testCallsGoOverOneKeptConnection() throws {
    for _ in 0..<10 { XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200) }
    XCTAssertEqual(count("connections"), 1)
  }

  func testAMachineIsReachedByItsNetworkAddressesItsTailnetOneAndItsTailnetName() throws {
    let all = [at, "https://100.101.102.103:4141", "https://[fd7a:115c::1]:4141", "https://pc.tail1234.ts.net"]
    XCTAssertEqual(try phone.keep(machine, all, nil).origins, all)
    for wrong in [["http://192.168.1.5:4141"], ["https://me:pass@192.168.1.5"], ["https://192.168.1.5/path"], []] { XCTAssertEqual(why { _ = try phone.keep(machine, wrong, nil) }, "invalid") }
  }

  func testAMachineIsReachedFromAnywhereAtItsHomesDoor() throws {
    for wrong in ["line://81.2.69.1", "line://81.2.69.1:0", "line://81.2.69.1:70000", "line://81.2.69.1:443/path", "line:"] { XCTAssertEqual(why { _ = try phone.keep(machine, [wrong], nil) }, "invalid", wrong) }
    XCTAssertEqual(try phone.keep(machine, [at, anywhere, "line://home.example:20350"], nil).origins.count, 3)
    func far(_ path: String, _ body: String? = nil, file: Bool = false) throws -> Reply {
      try phone.ask(machine, Ask(origin: anywhere, method: body == nil ? "GET" : "POST", path: path, body: body, file: file))
    }
    for _ in 0..<5 { XCTAssertEqual(try far("/api/echo").status, 200) }
    XCTAssertEqual(count("lines"), 1, "One connection, kept")
    XCTAssertEqual(try far("/api/large?bytes=12000000").body.count, 6_000_000)
    XCTAssertEqual(try Data(contentsOf: far("/api/picture", file: true).file!).count, 70_000)
    let long = String(repeating: "x", count: 3_000_000)
    XCTAssertTrue(try far("/api/echo", "\"\(long)\"").body.contains(long))
    phone.transport.connect("far", machine.id, origin: anywhere, path: "/api/runs/socket")
    XCTAssertEqual(phone.next()["open"] as? Bool, true)
    say("far", "hello from away")
    XCTAssertEqual(phone.next()["text"] as? String, "hello from away")
    // The phone slept: the ports here are others, and what was open goes on.
    phone.transport.refresh()
    XCTAssertEqual(try far("/api/echo").status, 200)
    say("far", "still there")
    XCTAssertEqual(phone.next()["text"] as? String, "still there")
  }

  func testASocketStaysWhileItsMachineAnswersAndEndsOnceItIsGone() throws {
    pingEvery = 1
    defer { pingEvery = 20 }
    for path in ["old", "echo"] {
      phone.transport.connect(path, machine.id, origin: at, path: "/api/\(path)")
      XCTAssertEqual(phone.next()["open"] as? Bool, true)
      Thread.sleep(forTimeInterval: 3)
      say(path, "still here")
      XCTAssertEqual(phone.next()["text"] as? String, "still here", path)
      phone.transport.cancel(path)
      XCTAssertEqual(phone.next()["end"] as? String, "cancelled")
    }
    phone.transport.connect("gone", machine.id, origin: at, path: "/api/gone")
    XCTAssertEqual(phone.next()["open"] as? Bool, true)
    XCTAssertEqual(phone.next()["end"] as? String, "cut")
  }

  func testAPageIsShownAtItsOwnAddressWithAPassAndNoToken() throws {
    for path in ["/launch-week/", "/launch-week/_filament/v/2/"] {
      let (url, status) = try phone.page(machine, shown + path)
      XCTAssertEqual(status, 302)
      XCTAssertEqual(url?.absoluteString, shown + path.replacingOccurrences(of: "/launch-week", with: "/launch-week/~cGFzcw.c2lnbmVk"))
    }
    let port = URL(string: shown)!.port!
    XCTAssertEqual(Pages.shared.pin("127.0.0.1", port)?.cert, pinned(), "The web view holds it to the machine's pin")
    XCTAssertNil(Pages.shared.pin("127.0.0.1", port + 1))
    let asked = count("pages")
    for wrong in ["https://localhost:\(port)/launch-week/", "https://elsewhere.example/launch-week/", "http://127.0.0.1:\(port)/launch-week/", "https://me:pass@127.0.0.1:\(port)/x/", "line://127.0.0.1:\(port)/x/", ""] {
      XCTAssertEqual(why { _ = try phone.page(machine, wrong) }, "invalid", wrong)
    }
    XCTAssertEqual(count("pages"), asked, "The token went nowhere else")
  }

  func testAPageIsShownFromAnywhereAtAPortOfItsOwn() throws {
    _ = try phone.keep(machine, [anywhere], nil)
    let first = try phone.page(machine, "https://127.0.0.1:1/launch-week/", from: anywhere).0!
    XCTAssertEqual(first.absoluteString, "https://127.0.0.1:\(first.port!)/launch-week/~cGFzcw.c2lnbmVk/")
    XCTAssertEqual(Pages.shared.pin("127.0.0.1", first.port!)?.cert, pinned())
    // Asked for again after the phone slept, it is still shown there: what it shows goes on asking at that port.
    phone.transport.refresh()
    XCTAssertEqual(try phone.page(machine, "https://127.0.0.1:1/other/", from: anywhere).0!.port, first.port)
    XCTAssertEqual(try phone.ask(machine, Ask(origin: anywhere, path: "/api/echo")).status, 200)
  }

  func testAMachineThatIsAnotherOrKnowsThePhoneNoMoreShowsNoPage() throws {
    _ = try phone.page(machine, shown + "/launch-week/")
    _ = tell("/revoke")
    let (url, status) = try phone.page(machine, shown + "/launch-week/")
    XCTAssertNil(url)
    XCTAssertEqual(status, 403)
    let asked = count("pages")
    _ = tell("/new-key")
    phone.transport.refresh()
    XCTAssertEqual(why { _ = try phone.page(machine, shown + "/launch-week/") }, "trust")
    XCTAssertEqual(count("pages"), asked)
  }

  func testAHomeThatKnowsThePhoneNoMoreOrIsNotThereAnswersNothing() throws {
    _ = try phone.keep(machine, [anywhere, "line://127.0.0.1:9"], nil)
    XCTAssertEqual(why { _ = try phone.ask(machine, Ask(origin: "line://127.0.0.1:9", path: "/api/echo")) }, "unreachable")
    _ = tell("/revoke")
    XCTAssertEqual(why { _ = try phone.ask(machine, Ask(origin: anywhere, path: "/api/echo")) }, "unreachable")
    XCTAssertEqual(count("/api/echo"), 0)
  }

  func testNoAnswerTakesAPairingAway() throws {
    for path in ["/api/say?status=200&body=garbage", "/api/say?status=200&body=%FF%FE", "/api/say?status=401", "/api/say?status=403", "/api/say?status=500"] { _ = try phone.get(machine, path) }
    XCTAssertEqual(why { _ = try phone.get(machine, "/api/half") }, "cut")
    _ = tell("/revoke")
    let refused = try phone.get(machine, "/api/echo")
    XCTAssertEqual(refused.status, 403)
    XCTAssertEqual(refused.headers["x-filament-stranger"], "1")
    XCTAssertEqual(try phone.machines().map(\.1), [true])
  }

  func testAPhoneThatLostItsKeyNamesItsMachinesAndPairsAgain() throws {
    phone.key = SymmetricKey(size: .bits256)
    phone.restart()
    XCTAssertEqual(try phone.machines().map { "\($0.name) \($1)" }, ["Sample host false"])
    XCTAssertEqual(why { _ = try phone.get(machine, "/api/echo") }, "locked")
    machine = try phone.paired(target)
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
    XCTAssertEqual(try phone.machines().map(\.1), [true])
  }

  func testAPictureComesAsItsBytesAndALongAnswerWhole() throws {
    let picture = try phone.get(machine, "/api/picture", file: true)
    XCTAssertEqual(picture.headers["content-type"], "image/png")
    XCTAssertEqual(try Data(contentsOf: picture.file!), Data((0..<70_000).map { UInt8($0 % 256) }))
    XCTAssertEqual(try phone.get(machine, "/api/picture", file: true).file, picture.file)
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: picture.file!.deletingLastPathComponent().path).count, 1)
    XCTAssertEqual(try phone.get(machine, "/api/large?bytes=12000000").body.count, 6_000_000)
    XCTAssertEqual(why { _ = try phone.get(machine, "/api/large?bytes=40000000") }, "large")
    XCTAssertEqual(why { _ = try phone.ask(machine, Ask(origin: at, path: "/api/slow?ms=3000", limit: 300)) }, "late")
  }

  private func say(_ id: String, _ text: String) {
    XCTAssertEqual(why { let _: Void = try phone.wait { phone.transport.send(id, text, $1) } }, "nothing")
  }

  private func open(_ id: String) {
    phone.transport.connect(id, machine.id, origin: at, path: "/api/runs/socket")
    XCTAssertEqual(phone.next()["open"] as? Bool, true)
  }

  func testFilesGoInTheBodyWhereTheirNamesStand() throws {
    let folder = FileManager.default.temporaryDirectory
    // One that ends within three bytes, over the edge of a piece, and one of none.
    let (large, empty) = (folder.appendingPathComponent("large"), folder.appendingPathComponent("empty"))
    let bytes = Data((0..<(3 * 256 * 1024 + 70_001)).map { UInt8(truncatingIfNeeded: $0 &* 31) })
    try bytes.write(to: large)
    try Data().write(to: empty)
    let ask = Ask(origin: at, method: "POST", path: "/api/echo", body: #"["é","<two>","<one>","end"]"#, carries: ["<one>": large, "<two>": empty])
    let said = try JSONSerialization.jsonObject(with: Data(phone.ask(machine, ask).body.utf8)) as! [String: Any]
    XCTAssertEqual(said["body"] as! String, #"["é","","\#(bytes.base64EncodedString())","end"]"#)
    XCTAssertEqual((said["headers"] as! [String: Any])["content-type"] as! String, "application/json")
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path).filter { $0.hasPrefix("said-") }, [])
    XCTAssertEqual(why { _ = try phone.ask(machine, Ask(origin: at, method: "POST", path: "/api/echo", body: "<one>", carries: ["<one>": folder.appendingPathComponent("none")])) }, "invalid")
  }

  func testAnAnswerIsOverWithItsHeadWhereThatIsAskedFor() throws {
    let begun = try phone.ask(machine, Ask(origin: at, method: "POST", path: "/api/begins", body: "{}", limit: 5000, head: true))
    XCTAssertEqual([begun.headers["x-filament-turn"], begun.body], ["7", ""])
    // A refusal says why all the same.
    XCTAssertEqual(try phone.ask(machine, Ask(origin: at, path: "/api/say?status=409&body=no", head: true)).body, "no")
  }

  func testASocketCarriesWordsBothWaysAndSaysHowItEnded() throws {
    open("one")
    for n in 1...200 { say("one", "word \(n) é") }
    for n in 1...200 { XCTAssertEqual(phone.next()["text"] as? String, "word \(n) é") }
    say("one", "large 6000000")
    XCTAssertEqual((phone.next()["text"] as? String)?.count, 3_000_000)
    say("one", "close")
    XCTAssertEqual(phone.next()["end"] as? String, "closed")
    open("two")
    say("two", "drop")
    XCTAssertEqual(phone.next()["end"] as? String, "cut")
    open("three")
    phone.transport.cancel("three")
    XCTAssertEqual(phone.next()["end"] as? String, "cancelled")
    _ = tell("/revoke")
    phone.transport.connect("four", machine.id, origin: at, path: "/api/runs/socket")
    let refused = phone.next()
    XCTAssertEqual(refused["end"] as? String, "refused")
    XCTAssertEqual(refused["status"] as? Int, 403)
    phone.transport.connect("five", "nobody", origin: at, path: "/api/runs/socket")
    XCTAssertEqual(phone.next()["end"] as? String, "unknown")
  }

  func testTheTokenGoesNowhereButToTheMachineAndNeverToTheApp() throws {
    for path in ["//192.0.2.7/api/echo", "https://192.0.2.7/", "api/echo", ""] { XCTAssertEqual(why { _ = try phone.get(machine, path) }, "invalid", path) }
    XCTAssertEqual(why { _ = try phone.ask(machine, Ask(origin: "https://192.0.2.7:4141", path: "/api/echo")) }, "invalid")
    XCTAssertEqual(try phone.get(machine, "/api/redirect").status, 307)
    XCTAssertEqual(count("/api/trap"), 0)
    XCTAssertFalse(String(decoding: phone.kept!, as: UTF8.self).contains("fdt_"))
    XCTAssertNil(try phone.get(machine, "/api/say?status=200").headers["set-cookie"])
    XCTAssertEqual(try phone.post(machine, "/api/echo", headers: ["Authorization": "Bearer other"]).status, 200)
  }

  func testARenewedCertificateIsTheSameMachineAfterARestartToo() throws {
    _ = tell("/renew")
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
    phone.restart()
    _ = tell("/renew")
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
  }

  func testAnotherMachineAtTheAddressHearsNothing() throws {
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
    _ = tell("/new-key")
    _ = tell("/fresh")
    XCTAssertEqual(why { _ = try phone.get(machine, "/api/echo") }, "trust")
    XCTAssertEqual(why { _ = try phone.post(machine, "/api/echo") }, "trust")
    phone.transport.connect("one", machine.id, origin: at, path: "/api/runs/socket")
    XCTAssertEqual(phone.next()["end"] as? String, "trust")
    XCTAssertEqual(count("/api/echo"), 0)
    _ = try phone.keep(machine, [at], print())
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
    XCTAssertEqual(why { _ = try phone.wait { (id, done: @escaping (Result<Reply, Fault>) -> Void) in phone.transport.look(id, Target(origin: at, print: String(repeating: "00", count: 32)), done) } }, "trust")
  }

  func testWhatMayHaveBeenHeardIsSentOnce() throws {
    XCTAssertEqual(why { _ = try phone.post(machine, "/api/hang-up") }, "cut")
    XCTAssertEqual(why { _ = try phone.ask(machine, Ask(origin: at, method: "DELETE", path: "/api/hang-up")) }, "cut")
    XCTAssertEqual(count("/api/hang-up"), 2)
  }

  func testAConnectionTheMachineClosedIsMadeAnew() throws {
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
    _ = tell("/cut")
    XCTAssertEqual(try phone.post(machine, "/api/echo").status, 200)
    phone.transport.refresh()
    XCTAssertEqual(try phone.post(machine, "/api/echo").status, 200)
    XCTAssertEqual(count("connections"), 3)
  }

  func testAMachineThatIsOffIsToldFromOneThatWentQuiet() throws {
    _ = tell("/down")
    XCTAssertEqual(why { _ = try phone.post(machine, "/api/echo") }, "unreachable")
    phone.transport.connect("one", machine.id, origin: at, path: "/api/runs/socket")
    XCTAssertEqual(phone.next()["end"] as? String, "unreachable")
    _ = tell("/up")
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
  }

  func testACallThatIsStoppedEndsAtOnce() throws {
    let began = Date()
    XCTAssertEqual(
      why {
        let _: Reply = try phone.wait { id, done in
          phone.transport.request(id, machine.id, Ask(origin: at, path: "/api/slow?ms=9000"), done)
          phone.transport.cancel(id)
        }
      }, "cancelled")
    XCTAssertLessThan(Date().timeIntervalSince(began), 5)
  }

  func testTheCertificateAtATypedAddressIsReadAndNothingIsAskedThere() throws {
    let new = Phone()
    XCTAssertEqual(try new.wait { new.transport.certificate($0, at, $1) }, try Pin.print(of: print()))
    XCTAssertEqual(count("connections"), 0)
    XCTAssertEqual(count("/"), 0)
  }

  func testPairingAgainTakesTheFirstPairingsPlaceThereToo() throws {
    guard case .refused(let refused) = try phone.pair(target, code: "WRONGONE") else { return XCTFail("It was let in") }
    XCTAssertEqual(refused.status, 403)
    // The first is signed out by the way the second came: one it was known by before may lead nowhere now.
    _ = try phone.keep(machine, ["https://127.0.0.1:1", at], nil)
    let again = try phone.paired(target)
    XCTAssertEqual(try phone.machines().count, 1)
    XCTAssertEqual(try phone.get(again, "/api/echo").status, 200)
    let by = Date(timeIntervalSinceNow: 5)
    while tell("/tokens") != "1", Date() < by { usleep(20_000) }
    XCTAssertEqual(tell("/tokens"), "1")
  }

  func testAMachineWithANewKeyIsKnownByTheDeviceThePhoneHadThere() throws {
    _ = tell("/new-key")
    let again = try phone.paired(target)
    XCTAssertEqual(try phone.get(again, "/api/echo").status, 200)
    // Another that says its id, and knows nothing of the phone.
    _ = tell("/new-key")
    _ = tell("/revoke")
    XCTAssertEqual(why { _ = try phone.pair(target) }, "taken")
    XCTAssertEqual(try phone.machines().count, 1)
  }

  func testAClaimAnsweredWithWhatCannotBeReadEndsTheCallAlone() throws {
    for (what, end) in [("deep", "cut"), ("large", "large")] {
      _ = tell("/claims-\(what)")
      XCTAssertEqual(why { _ = try phone.pair(target) }, end)
    }
    _ = tell("/claims-true")
    XCTAssertEqual(try phone.get(machine, "/api/echo").status, 200)
  }

  func testAPairingThatCannotBeWrittenDownIsGivenBack() throws {
    let new = Phone()
    new.full = true
    _ = tell("/revoke")
    XCTAssertEqual(why { _ = try new.pair(target) }, "unsaved")
    let by = Date(timeIntervalSinceNow: 5)
    while tell("/tokens") != "0", Date() < by { usleep(20_000) }
    XCTAssertEqual(tell("/tokens"), "0")
  }

  func testAMachineLetGoLeavesNothingBehind() throws {
    let file = try phone.get(machine, "/api/picture", file: true).file!
    open("one")
    let _: Void = try phone.wait { phone.transport.forget(machine.id, $1) }
    XCTAssertEqual(phone.next()["end"] as? String, "cancelled")
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    XCTAssertEqual(why { _ = try phone.get(machine, "/api/echo") }, "unknown")
  }

  func testANoteIsOpenedWithItsPairingsKeyAlone() throws {
    let said = try JSONSerialization.jsonObject(with: Data(tell("/note").utf8)) as! [String: Any]
    let key = Data(base64Encoded: said["key"] as! String)!
    let carried = said["carried"] as! [[String: Any]]
    let all = carried.map { opened($0) { $0 == said["name"] as? String ? key : nil } }
    XCTAssertEqual(all[0], Told(note: nil, gone: ["ask:r0"]))
    let note = all[1]!.note!
    XCTAssertEqual([note.id, note.machine, note.chat, note.title, note.sub, note.body, note.place], ["ask:r1", "test-machine", "c1", "Fix the login", "shop on Sample host", "Run a command?\nnpm test → “é”", "test-machine/c1"])
    XCTAssertEqual(all[1]!.gone, ["ask:r0"])
    XCTAssertEqual(note.act?.path, "/say?status=200")
    XCTAssertEqual(String(decoding: note.act!.allow, as: UTF8.self), "{\"choice\":\"allow\"}")
    XCTAssertEqual(all[2]!.note!.act, nil)
    XCTAssertNil(opened(carried[1]) { _ in Data(count: 32) }, "Another's key")
    XCTAssertNil(opened(carried[1]) { _ in nil })
    XCTAssertNil(opened(["aps": [:]]) { _ in key })
    XCTAssertEqual(NoteKeys.name("device-1").count, 16)
  }

  func testANotesAnswerGoesByTheWayThatIsOpen() throws {
    func answer(_ path: String) throws -> Reply { try phone.wait { phone.transport.answer(machine.id, path: path, Data("{\"choice\":\"allow\"}".utf8), $1) } }
    _ = try phone.keep(machine, ["https://127.0.0.1:1", "https://192.0.2.1:4141", at], nil)
    XCTAssertEqual(try answer("/api/begins").status, 200, "Its head is enough")
    XCTAssertEqual(count("/api/begins"), 1)
    XCTAssertEqual(try answer("/api/say?status=409&body=over").status, 409)
    _ = try phone.keep(machine, ["https://127.0.0.1:1"], nil)
    XCTAssertEqual(why { _ = try answer("/api/echo") }, "unreachable")
  }

  /// A frame as a machine writes one.
  private func frame(_ seq: Int, _ data: Data = Data([1]), key: Bool? = nil, of cast: String = "r-9") -> String {
    let way = key.map { "\"way\":\"video\",\"key\":\($0),\"codec\":\"avc1.640033\"" } ?? "\"way\":\"screencast\""
    return "{\"key\":\"\(cast)\",\"frame\":{\"tab\":\"t1\",\"seq\":\(seq),\"data\":\"\(data.base64EncodedString())\",\"width\":1280,\"height\":800,\(way)}}"
  }

  func testAFrameGoesToWhatShowsItsCastAndToNobodyElse() throws {
    let casts = Casts()
    var drew: [Int] = []
    XCTAssertFalse(casts.take("{\"key\":\"r-9\",\"cast\":{\"on\":true}}"))
    XCTAssertFalse(casts.take("{\"key\":\"r-1\",\"data\":{\"x\":\"y\",\"frame\":{\"tab\":\"t1\"}}}"), "A run's own event")
    // A page at rest sends one: it waits for its view, and a video from the piece it can begin at.
    for one in [frame(1), frame(2)] { XCTAssertTrue(casts.take(one)) }
    casts.show("r-9") { drew.append($0.seq) }
    XCTAssertEqual(drew, [2])
    XCTAssertTrue(casts.take(frame(3)))
    XCTAssertTrue(casts.take(frame(4, of: "r-10")))
    casts.leave("r-9")
    XCTAssertTrue(casts.take(frame(5)))
    casts.show("r-9") { drew.append($0.seq) }
    XCTAssertEqual(drew, [2, 3], "What came once it was left is nobody's")
    let film = Casts()
    for one in [frame(1, key: false), frame(2, key: true), frame(3, key: false)] { _ = film.take(one) }
    var pieces: [CastFrame] = []
    film.show("r-9") { pieces.append($0) }
    XCTAssertEqual(pieces.map { "\($0.seq) \($0.film) \($0.key)" }, ["2 true true", "3 true false"])
    XCTAssertEqual([pieces[0].width, pieces[0].height], [1280, 800])
  }

  func testAVideoIsMadeReadyForThePhonesDecoder() throws {
    XCTAssertEqual(Film.units(Data([0, 0, 0, 1, 9, 16, 0, 0, 1, 103, 7, 0, 0, 0, 1, 101, 0, 0, 3, 1])).map { [UInt8]($0) }, [[9, 16], [103, 7], [101, 0, 0, 3, 1]])
    XCTAssertEqual(Film.units(Data()), [])
    // A real video, as this Mac makes one: put the way the machine sends it, and read back whole.
    var session: VTCompressionSession?
    VTCompressionSessionCreate(allocator: nil, width: 320, height: 200, codecType: kCMVideoCodecType_H264, encoderSpecification: nil, imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &session)
    var image: CVPixelBuffer?
    CVPixelBufferCreate(nil, 320, 200, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &image)
    var sent: [(Bool, Data)] = []
    for at in 0..<3 {
      VTCompressionSessionEncodeFrame(session!, imageBuffer: image!, presentationTimeStamp: CMTime(value: Int64(at), timescale: 30), duration: .invalid, frameProperties: nil, infoFlagsOut: nil) { _, _, sample in
        guard let sample, let block = CMSampleBufferGetDataBuffer(sample) else { return }
        var bytes = [UInt8](repeating: 0, count: CMBlockBufferGetDataLength(block))
        CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: bytes.count, destination: &bytes)
        var out = Data()
        if at == 0 {
          for set in 0..<2 {
            var of: UnsafePointer<UInt8>?
            var size = 0
            CMVideoFormatDescriptionGetH264ParameterSetAtIndex(CMSampleBufferGetFormatDescription(sample)!, parameterSetIndex: set, parameterSetPointerOut: &of, parameterSetSizeOut: &size, parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil)
            out += Data([0, 0, 0, 1]) + Data(bytes: of!, count: size)
          }
        }
        var from = 0
        while from < bytes.count {
          let size = bytes[from..<from + 4].reduce(0) { $0 << 8 | Int($1) }
          out += Data([0, 0, 0, 1]) + Data(bytes[from + 4..<from + 4 + size])
          from += 4 + size
        }
        sent.append((at == 0, out))
      }
    }
    VTCompressionSessionCompleteFrames(session!, untilPresentationTimeStamp: .invalid)
    XCTAssertEqual(sent.count, 3)
    var film = Film()
    XCTAssertNil(film.sample(CastFrame(frame(9, sent[1].1, key: false))!), "Nothing it builds on came")
    let ready = sent.enumerated().compactMap { at, piece in film.sample(CastFrame(frame(at, piece.1, key: piece.0))!) }
    XCTAssertEqual(ready.count, 3)
    let size = CMVideoFormatDescriptionGetDimensions(film.format!)
    XCTAssertEqual([size.width, size.height], [320, 200])
    var decoder: VTDecompressionSession?
    VTDecompressionSessionCreate(allocator: nil, formatDescription: film.format!, decoderSpecification: nil, imageBufferAttributes: nil, outputCallback: nil, decompressionSessionOut: &decoder)
    var drawn = 0
    for sample in ready { VTDecompressionSessionDecodeFrame(decoder!, sampleBuffer: sample, flags: [], infoFlagsOut: nil) { status, _, image, _, _ in if status == noErr, image != nil { drawn += 1 } } }
    VTDecompressionSessionWaitForAsynchronousFrames(decoder!)
    XCTAssertEqual(drawn, 3)
  }

  func testATokenMovedToAnotherMachinesRowOpensNothing() throws {
    phone.kept = Data(String(decoding: phone.kept!, as: UTF8.self).replacingOccurrences(of: "test-machine", with: "other-machine").utf8)
    phone.restart()
    XCTAssertEqual(try phone.machines().map { "\($0.id) \($1)" }, ["other-machine false"])
  }
}
