import Foundation

/// The most text a reply may hand the app. What is larger is asked for as a file.
private let textMost = 32 * 1024 * 1024
/// The most a machine may say of itself, which anyone at an address is asked.
private let whoMost = 64 * 1024
private let pairLimit = 20_000
/// How long one of a machine's ways may take with an answer given on a note, and the start each is given on the next.
private let answerLimit = 20_000
private let nextWay = 1.5
/// What the name of a port here that leads to a machine's pages ends in.
private let pagesGate = " pages"

/// Where a machine is met for the first time: `print` is its certificate's, which an address on the tailnet does without.
struct Target {
  let origin: String
  let print: String?
}

/// `carries`: each name in here stands in `body` for its file's bytes in base64. `limit`: how long it may take, in
/// milliseconds; 0 for as long as it does. `file`: its answer is kept in a file. `head`: a good answer is its head alone.
struct Ask {
  let origin: String
  var method = "GET"
  let path: String
  var headers: [String: String] = [:]
  var body: String?
  var carries: [String: URL] = [:]
  var limit = 30_000
  var file = false
  var head = false
}

struct Reply {
  let status: Int
  let headers: [String: String]
  let body: String
  var file: URL?
}

/// This phone as Apple knows it: what reaches it, where, for which app, and the team that app is signed by.
struct PushPhone {
  let token: String
  let env: String
  let topic: String
  let team: String
}

/// A pairing's end: the machine, or the refusal in the machine's own words.
enum Paired {
  case machine(Machine)
  case refused(Reply)
}

/// The phone's connections to its machines. It holds what the app's JavaScript never sees — each machine's token — and
/// sends it to that machine alone: over a connection its pin proves, or to its name on the tailnet, which an authority
/// does. What is asked, and what an answer means, is the app's to say: no route is known here, and no refusal takes a
/// pairing away. Every call answers `done` once; `heard` is told what comes on the sockets. All of it happens on one
/// queue, `done` and `heard` too.
final class Transport {
  private let work = DispatchQueue(label: "filament.transport", qos: .userInitiated)
  private let book: Book
  private let files: URL
  private let heard: ([String: Any]) -> Void
  /// The connections, by the certificate each machine was paired with; under "" those to tailnet names.
  private var lines: [String: Line] = [:]
  private var going: [String: Going] = [:]
  private let keys = NoteKeys()
  /// The ports here that lead to machines from anywhere, by the pairing and the address each is for.
  private var gates: [String: Gate] = [:]
  private var closed = false

  init(book: Book, files: URL, heard: @escaping ([String: Any]) -> Void) {
    self.book = book
    self.files = files
    self.heard = heard
  }

  private func line(_ origin: URL, _ pin: Pin?) throws -> Line {
    let vouched = isVouched(origin)
    guard vouched || pin != nil else { throw Fault("invalid", "That address needs a certificate's fingerprint") }
    let name = vouched ? "" : pin!.cert
    // One made before the key was known gives way to it.
    if let line = lines[name], vouched || line.pin?.key != nil || pin?.key == nil { return line }
    lines[name]?.leave()
    let line = Line(pin: vouched ? nil : pin, on: work) { [weak self] in self?.book.learn($0) }
    lines[name] = line
    return line
  }

  /// The pin of a certificate, with its key where it was seen already: an old link is good still.
  private func pin(of print: String) throws -> Pin {
    let pin = Pin(cert: try Pin.print(of: print))
    if let seen = lines[pin.cert]?.pin, seen.key != nil { return seen }
    return book.known(pin)
  }

  private func url(_ origin: URL, _ path: String) throws -> URL {
    guard path.hasPrefix("/"), let url = URL(string: path, relativeTo: origin)?.absoluteURL, url.scheme == "https", url.host == origin.host, url.port == origin.port,
      url.user == nil, url.password == nil
    else { throw Fault("invalid", "That is no path") }
    return url
  }

  /// Where a machine's address is asked: there, or at a port here where that is its home's, from anywhere. `pages`: where
  /// it shows what its agents made, which has a port of its own.
  private func reached(_ machine: Machine, _ at: String, _ token: String, pages: Bool = false) throws -> URL {
    guard let home = try lineTo(at) else { return try origin(of: at) }
    let name = "\(machine.device) \(at)\(pages ? pagesGate : "")"
    if let gate = gates[name] {
      if gate.stands { return gate.origin }
      gate.close()
    }
    let gate = try Gate(to: home, token: token, pages: pages)
    gates[name] = gate
    return gate.origin
  }

  /// A machine's token, to be sent to one of its own addresses.
  private func token(_ machine: Machine, for at: String) throws -> String {
    guard machine.origins.contains(at) else { throw Fault("invalid", "That is not where the machine answers") }
    guard let token = book.token(machine) else { throw Fault("locked", "The phone cannot open this machine's token") }
    return token
  }

  /// What is asked of a machine, with its token on it.
  private func signed(_ machine: Machine, _ at: String, _ path: String, _ headers: [String: String]) throws -> (Line, URLRequest) {
    let token = try token(machine, for: at)
    let origin = try reached(machine, at, token)
    var request = URLRequest(url: try url(origin, path))
    for (name, value) in headers {
      guard !name.isEmpty, (name + value).unicodeScalars.allSatisfy({ (32...126).contains($0.value) }) else { throw Fault("invalid", "That is no header") }
      request.setValue(value, forHTTPHeaderField: name)
    }
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return (try line(origin, machine.pin), request)
  }

  private func go(
    _ id: String, _ machine: String?, _ line: Line, _ request: URLRequest, body: Said.Body? = nil, limit: Int, to file: URL? = nil, head: Bool = false, most: Int = textMost,
    _ done: @escaping (Result<Reply, Fault>) -> Void
  ) throws {
    guard going[id] == nil else { throw Fault("invalid", "That id is another call's") }
    going[id] = line.ask(request, body: body, limit: limit, to: file, head: head, most: most, of: machine) { [weak self] in
      self?.going[id] = nil
      done($0)
    }
  }

  private func asked<T>(_ done: @escaping (Result<T, Fault>) -> Void, _ start: @escaping () throws -> Void) {
    work.async { [self] in
      do {
        if closed { throw Fault("cancelled", "Stopped") }
        try start()
      } catch { done(.failure(error as? Fault ?? Fault("invalid", "That cannot be asked"))) }
    }
  }

  /// The fingerprint of the certificate shown at an address the person typed, for them to compare with their computer's.
  /// Nothing is asked of whoever answers there.
  func certificate(_ id: String, _ at: String, _ done: @escaping (Result<String, Fault>) -> Void) {
    asked(done) { [self] in
      let line = Line(pin: nil, on: work, looks: true) { _ in }
      try go(id, nil, line, URLRequest(url: origin(of: at)), limit: pairLimit) { end in
        line.close()
        done(line.shown.map { .success($0) } ?? end.flatMap { _ in .failure(Fault("trust", "It showed no certificate")) })
      }
    }
  }

  /// What a machine says of itself to anyone, before this phone is paired with it.
  func look(_ id: String, _ target: Target, _ done: @escaping (Result<Reply, Fault>) -> Void) {
    asked(done) { [self] in
      let origin = try origin(of: target.origin)
      let line = try line(origin, target.print.map(pin(of:)))
      try go(id, nil, line, URLRequest(url: url(origin, "/.well-known/filament")), limit: pairLimit, most: whoMost, done)
    }
  }

  /// Pairs this phone by a code, which works once: where the answer was cut, the code may be used up.
  func pair(_ id: String, _ target: Target, code: String, name: String, _ done: @escaping (Result<Paired, Fault>) -> Void) {
    asked(done) { [self] in
      let origin = try origin(of: target.origin)
      let pin = try target.print.map(pin(of:))
      var request = URLRequest(url: try url(origin, "/api/remote/claim"))
      request.httpMethod = "POST"
      let claim = try JSONEncoder().encode(["code": code, "name": name])
      try go(id, nil, line(origin, pin), request, body: .words(claim), limit: pairLimit, most: whoMost) { [self] result in
        let reply: Reply
        switch result {
        case .failure(let fault): return done(.failure(fault))
        case .success(let it): reply = it
        }
        guard reply.status == 200 else { return done(.success(.refused(reply))) }
        guard let said = try? JSONDecoder().decode(Claimed.self, from: Data(reply.body.utf8)) else { return done(.failure(Fault("cut", "The answer could not be read"))) }
        let machine = Machine(
          id: said.machine.id.lowercased(), device: said.device.id, scope: said.device.scope, name: said.machine.name, origins: [target.origin],
          pin: pin.map { (try? self.pin(of: $0.cert)) ?? $0 })
        checkSame(id, machine, said.token) { [self] same in
          do {
            if let same { throw same }
            done(.success(.machine(try keepNew(machine, said.token))))
          } catch {
            signOut(machine, said.token)
            done(.failure(error as? Fault ?? Fault("unsaved", "The pairing could not be written down")))
          }
        }
      }
    }
  }

  private struct Claimed: Decodable {
    struct Named: Decodable { let id, name: String }
    struct Device: Decodable { let id, scope: String }
    let token: String
    let machine: Named
    let device: Device
  }

  /// Writes a new pairing down. One this phone had with that machine is signed out there, by the way this one came.
  private func keepNew(_ machine: Machine, _ token: String) throws -> Machine {
    let old = try book.all().first { $0.id == machine.id }
    let oldToken = old.flatMap(book.token)
    let now = try book.seal(machine, token)
    try book.put(now)
    if let oldToken { signOut(now, oldToken) }
    if let old { keys.drop(NoteKeys.name(old.device)) }
    return now
  }

  /// Whether the machine just paired with is the one kept under its id: nil where it is, or none is. A machine says its
  /// id unasked, so another one could say it and be written to in its place: it is taken for the same where its
  /// certificate or its key is, or its name on the tailnet, or where it lists the device this phone had there, which no
  /// other knows (the command line's rule, services/machines/remotes.js `notKept`).
  private func checkSame(_ id: String, _ now: Machine, _ token: String, _ done: @escaping (Fault?) -> Void) {
    let taken = Fault("taken", "It says it is a machine this phone is paired with, and does not know the phone")
    do {
      guard let old = try book.all().first(where: { $0.id == now.id }) else { return done(nil) }
      if let its = now.pin {
        if let was = old.pin, its.cert == was.cert || (its.key != nil && its.key == was.key) { return done(nil) }
      } else if old.origins.contains(now.origins[0]) {
        return done(nil)
      }
      let origin = try origin(of: now.origins[0])
      var request = URLRequest(url: try url(origin, "/api/remote/devices"))
      request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
      try go(id, nil, line(origin, now.pin), request, limit: pairLimit) { result in
        if case .failure(let fault) = result, fault.reason == "cancelled" { return done(fault) }
        // It lists none: a device that only reads is told of no other.
        let listed = (try? result.get()).flatMap { try? JSONDecoder().decode(Listed.self, from: Data($0.body.utf8)) }
        done(listed?.devices.contains { $0.id == old.device } == true ? nil : taken)
      }
    } catch {
      done(error as? Fault ?? taken)
    }
  }

  private struct Listed: Decodable {
    struct Device: Decodable { let id: String }
    let devices: [Device]
  }

  /// Its answer changes nothing here: a machine out of reach keeps a device its person can take off its list.
  private func signOut(_ machine: Machine, _ token: String) {
    guard let origin = try? origin(of: machine.origins[0]), let line = try? line(origin, machine.pin), let url = try? url(origin, "/api/remote/sign-out") else { return }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    _ = line.ask(request, body: .words(Data()), limit: pairLimit, to: nil, head: false, most: textMost, of: nil) { _ in }
  }

  /// Each machine, and whether its token can be opened.
  func machines(_ done: @escaping (Result<[(Machine, Bool)], Fault>) -> Void) {
    asked(done) { [self] in done(.success(try book.all().map { ($0, book.token($0) != nil) })) }
  }

  /// Where a machine answers now, by its own word: the app read it over a way that proved the machine.
  func keep(_ id: String, origins: [String], print: String?, _ done: @escaping (Result<(Machine, Bool), Fault>) -> Void) {
    asked(done) { [self] in
      var machine = try book.get(id)
      if let said = try print.map(pin(of:)), said.cert != machine.pin?.cert { machine.pin = said }
      guard !origins.isEmpty else { throw Fault("invalid", "A machine answers somewhere") }
      if try origins.contains(where: { try lineTo($0) != nil || !isVouched(try origin(of: $0)) }), machine.pin == nil {
        throw Fault("invalid", "An address on a network needs a certificate's fingerprint")
      }
      machine.origins = origins
      try book.put(machine)
      done(.success((machine, book.token(machine) != nil)))
    }
  }

  /// Lets a machine go here. Signing out there is asked for before it.
  func forget(_ id: String, _ done: @escaping (Result<Void, Fault>) -> Void) {
    asked(done) { [self] in
      let machine = try book.get(id)
      try book.drop(id)
      keys.drop(NoteKeys.name(machine.device))
      going.values.filter { $0.machine == id }.forEach { $0.stop(Fault("cancelled", "Stopped")) }
      if let pin = machine.pin { lines.removeValue(forKey: pin.cert)?.close() }
      shutGates { $0.hasPrefix("\(machine.device) ") }
      try? FileManager.default.removeItem(at: folder(id))
      done(.success(()))
    }
  }

  /// Its files. A machine names itself, so its name is no folder's.
  private func folder(_ id: String) -> URL { files.appendingPathComponent(sha256(Data(id.utf8)), isDirectory: true) }

  func request(_ id: String, _ machine: String, _ ask: Ask, _ done: @escaping (Result<Reply, Fault>) -> Void) {
    asked(done) { [self] in
      guard !ask.method.isEmpty, ask.method.allSatisfy({ ("A"..."Z").contains($0) }) else { throw Fault("invalid", "That is no method") }
      var (line, request) = try signed(book.get(machine), ask.origin, ask.path, ask.headers)
      request.httpMethod = ask.method
      let words = ask.body ?? ""
      let body: Said.Body? = ask.method == "GET" ? nil : ask.carries.isEmpty ? .words(Data(words.utf8)) : try written(words, ask.carries)
      let file = ask.file ? folder(machine).appendingPathComponent(sha256(Data(ask.path.utf8))) : nil
      try go(id, machine, line, request, body: body, limit: ask.limit, to: file, head: ask.head, done)
    }
  }

  /// Where a page its agents made is shown from: the page's own address there, with a pass in it that opens that page alone
  /// for some hours. Its machine gives it for the token, which goes no further than this. Nil where it gave none, with what
  /// it answered.
  func page(_ id: String, _ machine: String, origin at: String, _ page: String, _ done: @escaping (Result<(URL?, Int), Fault>) -> Void) {
    asked(done) { [self] in
      let its = try book.get(machine)
      let token = try token(its, for: at)
      guard var parts = URLComponents(string: page) else { throw Fault("invalid", "That is no page's address") }
      let path = parts.percentEncodedPath
      parts.path = ""
      let from: URL
      if try lineTo(at) != nil {
        from = try reached(its, at, token, pages: true)
      } else {
        from = try origin(of: parts.string ?? "")
        guard from.host?.lowercased() == (try origin(of: at).host?.lowercased()) else { throw Fault("invalid", "That page is another machine's") }
      }
      var request = URLRequest(url: try url(from, path))
      request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
      let line = try line(from, its.pin)
      try go(id, machine, line, request, limit: pairLimit, most: whoMost) { [self] result in
        // A port here that leads nowhere any more is made anew the next time.
        if case .failure(let fault) = result, fault.reason == "unreachable" { shutGates { $0 == "\(its.device) \(at)\(pagesGate)" } }
        done(result.flatMap { reply in
          guard reply.status == 302 else { return .success((nil, reply.status)) }
          guard let to = reply.headers["location"], to.contains("/~"), let led = try? url(from, to) else { return .failure(Fault("cut", "The answer could not be read")) }
          Pages.shared.expect(from, line.pin)
          return .success((led, reply.status))
        })
      }
    }
  }

  /// Tells a machine what to tell this phone of while the app is out of sight, with the key to seal it by; or that it is
  /// to tell it nothing any more.
  func tell(_ id: String, _ machine: String, origin: String, _ phone: PushPhone?, wants: [String: Bool], _ done: @escaping (Result<Reply, Fault>) -> Void) {
    asked(done) { [self] in
      let its = try book.get(machine)
      var (line, request) = try signed(its, origin, "/api/push/phone", [:])
      request.httpMethod = phone == nil ? "DELETE" : "POST"
      var said = Data()
      if let phone {
        let name = NoteKeys.name(its.device)
        guard let key = keys.made(name) else { throw Fault("locked", "The phone could not keep a key for its notes") }
        said = try JSONSerialization.data(withJSONObject: [
          "token": phone.token, "env": phone.env, "topic": phone.topic, "team": phone.team, "key": ["id": name, "bytes": key.base64EncodedString()], "wants": wants,
        ] as [String: Any])
      }
      try go(id, machine, line, request, body: .words(said), limit: pairLimit, most: whoMost, done)
    }
  }

  /// An answer given on a note, with no app at hand to say where its machine is now: each of its ways is tried, the next
  /// one beside one that is slow. Said twice, the machine takes the first: where any took it, it was taken.
  func answer(_ machine: String, path: String, _ words: Data, _ done: @escaping (Result<Reply, Fault>) -> Void) {
    asked(done) { [self] in
      let its = try book.get(machine)
      var left = its.origins[...]
      var out: Set<String> = []
      var over = false
      var end: Result<Reply, Fault> = .failure(Fault("unreachable", "Nobody answered there"))
      func heard(_ id: String, _ result: Result<Reply, Fault>) {
        out.remove(id)
        if over { return }
        if case .success(let reply) = result {
          end = result
          if reply.status < 300 { left = [] }
        } else if case .failure = end { end = result }
        next()
        guard left.isEmpty, out.isEmpty || (try? end.get()).map({ $0.status < 300 }) == true else { return }
        over = true
        out.forEach { going[$0]?.stop(Fault("cancelled", "Stopped")) }
        done(end)
      }
      func next() {
        guard !over, !closed, let way = left.popFirst() else { return }
        let id = UUID().uuidString
        out.insert(id)
        do {
          var (line, request) = try signed(its, way, path, [:])
          request.httpMethod = "POST"
          // Its turn goes on with it, and is not waited for.
          try go(id, machine, line, request, body: .words(words), limit: answerLimit, head: true) { heard(id, $0) }
        } catch { return heard(id, .failure(error as? Fault ?? Fault("invalid", "That cannot be asked"))) }
        work.asyncAfter(deadline: .now() + nextWay) { next() }
      }
      next()
    }
  }

  /// The words with each name's file in its place, written to a file: together they may be more than the app has room for.
  private func written(_ words: String, _ carries: [String: URL]) throws -> Said.Body {
    let files = FileManager.default
    let to = files.temporaryDirectory.appendingPathComponent("said-\(UUID().uuidString)")
    guard files.createFile(atPath: to.path, contents: nil), let out = try? FileHandle(forWritingTo: to) else { throw Fault("full", "There is no room to send it from") }
    defer { try? out.close() }
    do {
      var left = words[...]
      while let (at, file) = carries.compactMap({ name, file in left.range(of: name).map { ($0, file) } }).min(by: { $0.0.lowerBound < $1.0.lowerBound }) {
        try out.write(contentsOf: Data(left[..<at.lowerBound].utf8))
        let bytes = try FileHandle(forReadingFrom: file)
        defer { try? bytes.close() }
        // Of three bytes each, so that none but the last is filled up.
        while try autoreleasepool(invoking: {
          guard let piece = try bytes.read(upToCount: 3 * 256 * 1024), !piece.isEmpty else { return false }
          try out.write(contentsOf: piece.base64EncodedData())
          return true
        }) {}
        left = left[at.upperBound...]
      }
      try out.write(contentsOf: Data(left.utf8))
      return .file(to, size: Int(try out.offset()))
    } catch {
      try? files.removeItem(at: to)
      throw Fault("invalid", "A file it carries could not be read")
    }
  }

  /// Opens a socket. What comes on it is `heard` under its id: `open`, each `text`, and one `end`, its reason.
  func connect(_ id: String, _ machine: String, origin: String, path: String) {
    work.async { [self] in
      do {
        if closed { throw Fault("cancelled", "Stopped") }
        guard going[id] == nil else { throw Fault("invalid", "That id is another call's") }
        let (line, request) = try signed(book.get(machine), origin, path, [:])
        var framed = DispatchTime(uptimeNanoseconds: 0)
        going[id] = line.open(request, of: machine) { [weak self] said in
          switch said {
          case .open: self?.heard(["id": id, "open": true])
          case .text(let text):
            guard Casts.shared.take(text) else {
              self?.heard(["id": id, "text": text])
              return
            }
            // The line is there, though the app is shown none of it.
            guard framed + 1 < .now() else { return }
            framed = .now()
            self?.heard(["id": id, "frames": true])
          case .end(let reason, let status):
            self?.going[id] = nil
            self?.heard(["id": id, "end": reason, "status": status])
          }
        }
      } catch {
        heard(["id": id, "end": (error as? Fault)?.reason ?? "invalid", "status": 0])
      }
    }
  }

  /// Says something on a socket. What one that ended was given was not said.
  func send(_ id: String, _ text: String, _ done: @escaping (Result<Void, Fault>) -> Void) {
    asked(done) { [self] in
      guard let socket = going[id], socket.say(text) else { throw Fault("unreachable", "The socket did not take it") }
      done(.success(()))
    }
  }

  /// Stops a call, or closes a socket.
  func cancel(_ id: String) { work.async { [self] in going[id]?.stop(Fault("cancelled", "Stopped")) } }

  private func shutGates(_ which: (String) -> Bool = { _ in true }) {
    for name in gates.keys.filter(which) { gates.removeValue(forKey: name)?.close() }
  }

  /// Lets go of the connections kept for the next call, and of the ports here: the phone slept or went to another
  /// network, and they may lead nowhere. A port a page is shown from stays: it goes on asking there, by connections anew.
  func refresh() {
    work.async { [self] in
      shutGates { !$0.hasSuffix(pagesGate) }
      gates.values.forEach { $0.cut() }
      lines.values.forEach { $0.renew() }
    }
  }

  func close() {
    work.async { [self] in
      closed = true
      going.values.forEach { $0.stop(Fault("cancelled", "Stopped")) }
      lines.values.forEach { $0.close() }
      lines = [:]
      shutGates()
    }
  }
}
