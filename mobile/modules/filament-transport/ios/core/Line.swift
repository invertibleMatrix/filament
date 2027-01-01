import Foundation

/// How often a socket is asked whether its machine is still there: one that slept, or a network that went, says no end.
var pingEvery = 20
/// The largest message a socket takes, and how long one may take to open.
private let messageMost = 64 * 1024 * 1024
private let upgradeLimit = 12_000

/// What comes on a socket, its end last and once.
enum Said {
  /// What a request says: words, or a file of them, which goes once they are sent.
  enum Body {
    case words(Data)
    case file(URL, size: Int)
  }
  case open
  case text(String)
  case end(String, status: Int)
}

/// A call or a socket under way.
final class Going {
  let machine: String?
  fileprivate let task: URLSessionTask
  fileprivate var fault: Fault?
  fileprivate var sent = false
  fileprivate var ended: ((Result<Reply, Fault>) -> Void)?
  fileprivate var told: ((Said) -> Void)?
  fileprivate var bytes = Data()
  fileprivate var file: (to: URL, part: URL, out: FileHandle)?
  fileprivate var to: URL?
  fileprivate var says: URL?
  /// Whether a good answer is over with its head, and that it was.
  fileprivate var head = false
  fileprivate var headed = false
  fileprivate var most = 0
  fileprivate var limit: DispatchWorkItem?
  fileprivate var opened = false
  /// Whether the last ping was answered.
  fileprivate var there = false

  fileprivate init(_ task: URLSessionTask, of machine: String?) {
    self.task = task
    self.machine = machine
  }

  /// The first reason it was stopped for is the one it ends with.
  func stop(_ why: Fault) {
    if fault == nil { fault = why }
    task.cancel()
  }

  /// Whether an open socket took it. One that does not go after all ends the socket, which `receive` hears.
  func say(_ text: String) -> Bool {
    guard let socket = task as? URLSessionWebSocketTask, opened, fault == nil else { return false }
    socket.send(.string(text)) { _ in }
    return true
  }
}

/// The connections to one machine, kept open and used again, so that a run of calls pays one handshake. Each is taken
/// only where the machine's pin holds; with none, where an authority vouches for its name. No other pin's calls go here.
final class Line: NSObject, URLSessionDataDelegate, URLSessionWebSocketDelegate {
  private(set) var pin: Pin?
  private let work: DispatchQueue
  private let learned: (Pin) -> Void
  /// One that only looks at who answers: it reads the certificate it is shown, `shown`, and ends the connection there.
  private let looks: Bool
  private(set) var shown: String?
  private var going: [URLSessionTask: Going] = [:]
  /// Whether a ping was ever answered here. The system hears no answer of a Filament of before 0.9.100, whose pongs are
  /// empty: silence there says nothing of the machine.
  private var answers = false
  private lazy var session = made()

  init(pin: Pin?, on work: DispatchQueue, looks: Bool = false, learned: @escaping (Pin) -> Void) {
    self.pin = pin
    self.work = work
    self.looks = looks
    self.learned = learned
  }

  private func made() -> URLSession {
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil
    config.httpShouldSetCookies = false
    config.urlCache = nil
    config.urlCredentialStorage = nil
    config.connectionProxyDictionary = [:]
    config.httpMaximumConnectionsPerHost = 16
    config.tlsMinimumSupportedProtocolVersion = .TLSv12
    // How long a call may take is its own (`ask`): the system's idle limit would end one that waits for a long answer.
    config.timeoutIntervalForRequest = 7 * 24 * 3600
    let queue = OperationQueue()
    queue.maxConcurrentOperationCount = 1
    queue.underlyingQueue = work
    return URLSession(configuration: config, delegate: self, delegateQueue: queue)
  }

  /// What is under way goes on over the connections it has.
  func leave() { session.finishTasksAndInvalidate() }

  func renew() {
    leave()
    session = made()
  }

  func close() { session.invalidateAndCancel() }

  private func follow(_ task: URLSessionTask, of machine: String?, limit: Int, _ why: Fault) -> Going {
    let mine = Going(task, of: machine)
    going[task] = mine
    if limit > 0 {
      let end = DispatchWorkItem { [weak mine] in mine?.stop(why) }
      mine.limit = end
      work.asyncAfter(deadline: .now() + .milliseconds(limit), execute: end)
    }
    return mine
  }

  /// `body`: of a request that changes something there. It is sent once: the system tries some again by itself, and asks
  /// for the body anew as it does, which it is not given.
  func ask(_ request: URLRequest, body: Said.Body?, limit: Int, to file: URL?, head: Bool, most: Int, of machine: String?, _ done: @escaping (Result<Reply, Fault>) -> Void) -> Going {
    var request = request
    var says: URL?
    if let body {
      let size: Int
      switch body {
      case .words(let words): (request.httpBodyStream, size) = (InputStream(data: words), words.count)
      case .file(let file, let long): (request.httpBodyStream, size, says) = (InputStream(url: file), long, file)
      }
      request.setValue(String(size), forHTTPHeaderField: "Content-Length")
      if size > 0 { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
    }
    let mine = follow(session.dataTask(with: request), of: machine, limit: limit, Fault("late", "No whole answer in time"))
    mine.ended = done
    mine.to = file
    mine.says = says
    mine.head = head
    mine.most = most
    mine.task.resume()
    return mine
  }

  func open(_ request: URLRequest, of machine: String, _ told: @escaping (Said) -> Void) -> Going {
    let task = session.webSocketTask(with: request)
    task.maximumMessageSize = messageMost
    let mine = follow(task, of: machine, limit: upgradeLimit, Fault("unreachable", "No answer there"))
    mine.told = told
    task.resume()
    return mine
  }

  private func of(_ task: URLSessionTask) -> Going? { going[task] }

  // Who answers.

  func urlSession(
    _ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = challenge.protectionSpace.serverTrust else {
      return completionHandler(.cancelAuthenticationChallenge, nil)
    }
    if looks {
      shown = Pin.leaf(trust).map { sha256(SecCertificateCopyData($0) as Data) }
      return completionHandler(.cancelAuthenticationChallenge, nil)
    }
    guard let known = pin else { return completionHandler(.performDefaultHandling, nil) }
    guard let seen = known.seen(trust) else {
      if let mine = of(task), mine.fault == nil { mine.fault = Fault("trust", "Another machine answers there") }
      return completionHandler(.cancelAuthenticationChallenge, nil)
    }
    pin = seen
    learned(seen)
    completionHandler(.useCredential, URLCredential(trust: trust))
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, needNewBodyStream completionHandler: @escaping (InputStream?) -> Void) { completionHandler(nil) }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }

  // A call's answer.

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    let mine = of(dataTask)
    let good = (response as? HTTPURLResponse).map { (200...299).contains($0.statusCode) } == true
    mine?.headed = good && mine?.head == true
    defer { completionHandler(mine?.headed == true ? .cancel : .allow) }
    guard let mine, good, !mine.headed, let to = mine.to else { return }
    let folder = to.deletingLastPathComponent()
    let part = folder.appendingPathComponent("part-\(UUID().uuidString)")
    let files = FileManager.default
    try? files.createDirectory(at: folder, withIntermediateDirectories: true)
    guard files.createFile(atPath: part.path, contents: nil), let out = try? FileHandle(forWritingTo: part) else {
      return mine.stop(Fault("full", "The file could not be kept"))
    }
    mine.file = (to, part, out)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard let mine = of(dataTask), mine.fault == nil else { return }
    if let file = mine.file {
      do { try file.out.write(contentsOf: data) } catch { mine.stop(Fault("full", "The file could not be kept")) }
    } else if mine.bytes.count + data.count > mine.most {
      mine.stop(Fault("large", "The answer is too large to hand over as text"))
    } else {
      mine.bytes.append(data)
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didFinishCollecting metrics: URLSessionTaskMetrics) {
    of(task)?.sent = metrics.transactionMetrics.last?.requestStartDate != nil
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let mine = going.removeValue(forKey: task) else { return }
    mine.limit?.cancel()
    try? mine.file?.out.close()
    mine.says.map { try? FileManager.default.removeItem(at: $0) }
    let fault = mine.headed ? nil : error.map { mine.fault ?? why($0 as NSError, sent: mine.sent) }
    if let told = mine.told { return told(ended(mine, fault, task.response as? HTTPURLResponse)) }
    mine.ended?(answer(mine, fault, task.response as? HTTPURLResponse))
  }

  private func answer(_ mine: Going, _ fault: Fault?, _ response: HTTPURLResponse?) -> Result<Reply, Fault> {
    defer { mine.file.map { try? FileManager.default.removeItem(at: $0.part) } }
    // A limit that came up while nothing was sent: the machine was not there.
    if let fault { return .failure(fault.reason == "late" && !mine.sent ? Fault("unreachable", "No answer there") : fault) }
    guard let response else { return .failure(Fault("cut", "The answer could not be read")) }
    var headers: [String: String] = [:]
    for (name, value) in response.allHeaderFields { headers[String(describing: name).lowercased()] = String(describing: value) }
    headers["set-cookie"] = nil
    if let file = mine.file {
      let files = FileManager.default
      try? files.removeItem(at: file.to)
      do { try files.moveItem(at: file.part, to: file.to) } catch { return .failure(Fault("full", "The file could not be kept")) }
      return .success(Reply(status: response.statusCode, headers: headers, body: "", file: file.to))
    }
    return .success(Reply(status: response.statusCode, headers: headers, body: String(decoding: mine.bytes, as: UTF8.self)))
  }

  private func why(_ error: NSError, sent: Bool) -> Fault {
    switch error.code {
    case NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasBadDate, NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid:
      return Fault("trust", "Another machine answers there")
    default:
      return sent ? Fault("cut", "The connection ended before the answer did") : Fault("unreachable", "No answer there")
    }
  }

  // A socket.

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
    guard let mine = of(webSocketTask) else { return }
    mine.limit?.cancel()
    mine.opened = true
    mine.told?(.open)
    receive(webSocketTask)
    ping(webSocketTask)
  }

  private func ping(_ task: URLSessionWebSocketTask) {
    work.asyncAfter(deadline: .now() + .seconds(pingEvery)) { [weak self] in
      guard let self, let mine = self.of(task) else { return }
      mine.there = false
      task.sendPing { [weak self] error in
        guard error == nil else { return }
        self?.work.async {
          mine.there = true
          self?.answers = true
        }
      }
      self.work.asyncAfter(deadline: .now() + .seconds(pingEvery)) { [weak self] in
        guard let self, self.of(task) != nil else { return }
        // Ended here, it reads as cut: it was open, and no reason was given.
        if mine.there || !self.answers { self.ping(task) } else { task.cancel() }
      }
    }
  }

  private func receive(_ task: URLSessionWebSocketTask) {
    task.receive { [weak self] result in
      self?.work.async {
        guard let self, let mine = self.of(task) else { return }
        // A failure is told once the task has ended.
        guard case .success(let message) = result else { return task.cancel() }
        if case .string(let text) = message, mine.fault == nil { mine.told?(.text(text)) }
        self.receive(task)
      }
    }
  }

  private func ended(_ mine: Going, _ fault: Fault?, _ response: HTTPURLResponse?) -> Said {
    if let fault = mine.fault { return .end(fault.reason, status: 0) }
    if mine.opened { return .end((mine.task as? URLSessionWebSocketTask)?.closeCode == .invalid ? "cut" : "closed", status: 0) }
    if let status = response?.statusCode, status != 101 { return .end("refused", status: status) }
    return .end(fault?.reason == "trust" ? "trust" : "unreachable", status: 0)
  }
}
