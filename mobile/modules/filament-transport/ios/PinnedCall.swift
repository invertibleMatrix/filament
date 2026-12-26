import CryptoKit
import Foundation
import Security

enum Pin {
  case leaf(String)
  case key(String)

  private func digest(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
  }

  func verify(_ trust: SecTrust, host: String) -> String? {
    guard SecTrustSetNetworkFetchAllowed(trust, false) == errSecSuccess,
      let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let leaf = chain.first,
      let key = SecCertificateCopyKey(leaf),
      let raw = SecKeyCopyExternalRepresentation(key, nil) as Data?,
      let publicKey = try? P256.Signing.PublicKey(x963Representation: raw)
    else { return nil }

    // Filament uses P-256. CryptoKit exports DER SubjectPublicKeyInfo, unlike SecKey's raw point.
    let spki = digest(publicKey.derRepresentation)
    switch self {
    case .leaf(let fingerprint):
      guard digest(SecCertificateCopyData(leaf) as Data) == fingerprint else { return nil }
    case .key(let expected):
      guard spki == expected else { return nil }
    }
    guard SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, host as CFString)) == errSecSuccess,
      SecTrustSetAnchorCertificates(trust, [leaf] as CFArray) == errSecSuccess,
      SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
      SecTrustEvaluateWithError(trust, nil)
    else { return nil }
    return spki
  }
}

// One ephemeral session per operation. All callbacks and registry mutations use the same serial queue.
final class PinnedCall: NSObject, URLSessionDataDelegate, URLSessionWebSocketDelegate, @unchecked Sendable {
  static let identityLimit = 64 * 1024
  private let origin: URL
  private let pin: Pin
  private let limit: Int
  private var session: URLSession?
  private var spki: String?
  private var status = 0
  private var data = Data()
  private var completion: ((Result<(Reply, String), TransportFailure>) -> Void)?
  private var events: ((StreamEvent) -> Void)?
  private var decoder = EventDecoder()
  private var canSend = false
  private var socket: URLSessionWebSocketTask?

  init(origin: URL, pin: Pin, limit: Int = identityLimit) {
    self.origin = origin
    self.pin = pin
    self.limit = limit
  }

  func start(_ request: URLRequest, queue: OperationQueue,
    completion: @escaping (Result<(Reply, String), TransportFailure>) -> Void
  ) {
    self.completion = completion
    makeSession(queue).dataTask(with: request).resume()
  }

  private func makeSession(_ queue: OperationQueue) -> URLSession {
    let config = URLSessionConfiguration.ephemeral
    config.urlCredentialStorage = nil
    config.httpCookieStorage = nil
    config.httpShouldSetCookies = false
    config.urlCache = nil
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    config.timeoutIntervalForRequest = events == nil ? 30 : 90
    let session = URLSession(configuration: config, delegate: self, delegateQueue: queue)
    self.session = session
    return session
  }

  func open(_ request: URLRequest, kind: StreamSpec.Kind, queue: OperationQueue,
    emit: @escaping (StreamEvent) -> Void
  ) {
    events = emit
    let session = makeSession(queue)
    switch kind {
    case .events:
      session.dataTask(with: request).resume()
    case .runs, .terminal:
      canSend = kind == .runs
      let task = session.webSocketTask(with: request)
      task.maximumMessageSize = Follow.frameLimit
      socket = task
      task.resume()
    }
  }

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask,
    didOpenWithProtocol protocolName: String?
  ) {
    guard spki != nil else { return finish(.failure(.trust)) }
    events?(.open)
    receive()
  }

  private func receive() {
    socket?.receive { [weak self] result in
      guard let self, self.events != nil else { return }
      switch result {
      case .success(.string(let value)):
        guard value.utf8.count <= Follow.frameLimit else { return self.finish(.failure(.overflow)) }
        guard !Credential.containsToken(value) else { return self.finish(.failure(.denied)) }
        self.events?(.message(value))
        self.receive()
      case .success:
        self.finish(.failure(.denied))
      case .failure(let error):
        self.finish(.failure(self.failure(error, task: self.socket)))
      }
    }
  }

  func send(_ text: String, completion: @escaping (TransportFailure?) -> Void) {
    guard canSend, let socket, spki != nil else { return completion(.denied) }
    socket.send(.string(text)) { [weak self] error in
      guard let self, self.events != nil else { return completion(.cancel) }
      if let error {
        let reason = self.failure(error, task: self.socket)
        completion(reason)
        self.finish(.failure(reason))
      } else {
        completion(nil)
      }
    }
  }

  private func failure(_ error: Error?, task: URLSessionTask?) -> TransportFailure {
    if let status = (task?.response as? HTTPURLResponse)?.statusCode, [401, 403].contains(status) {
      return .denied
    }
    if socket?.closeCode == .messageTooBig || (error as? URLError)?.code == .dataLengthExceedsMaximum {
      return .overflow
    }
    return .offline
  }

  func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    let space = challenge.protectionSpace
    guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust, !space.isProxy(),
      let host = origin.host, space.host.lowercased() == host.lowercased(),
      space.port == (origin.port ?? 443), let trust = space.serverTrust,
      let verified = pin.verify(trust, host: host)
    else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      finish(.failure(.trust))
      return
    }
    spki = verified
    completionHandler(.useCredential, URLCredential(trust: trust))
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    urlSession(session, didReceive: challenge, completionHandler: completionHandler)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
    finish(.failure(.denied))
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask,
    didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    guard spki != nil, let http = response as? HTTPURLResponse, !(300...399).contains(http.statusCode) else {
      completionHandler(.cancel)
      finish(.failure(spki == nil ? .trust : .denied))
      return
    }
    if let events {
      guard http.statusCode == 200, http.mimeType == "text/event-stream" else {
        completionHandler(.cancel)
        finish(.failure(failure(nil, task: dataTask)))
        return
      }
      events(.open)
      completionHandler(.allow)
      return
    }
    guard response.expectedContentLength <= limit else {
      completionHandler(.cancel)
      finish(.failure(.overflow))
      return
    }
    status = http.statusCode
    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive chunk: Data) {
    if let events {
      do {
        try decoder.feed(chunk) { body in
          guard !Credential.containsToken(body) else { throw TransportFailure.denied }
          events(.message(body))
        }
      } catch {
        finish(.failure(error as? TransportFailure ?? .denied))
      }
      return
    }
    guard completion != nil else { return }
    guard chunk.count <= limit - data.count else { return finish(.failure(.overflow)) }
    data.append(chunk)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard error == nil, let spki, status != 0 else {
      return finish(.failure(failure(error, task: task)))
    }
    finish(.success((Reply(status: status, data: data), spki)))
  }

  func cancel() {
    finish(.failure(.cancel))
  }

  private func finish(_ result: Result<(Reply, String), TransportFailure>) {
    let callback = completion
    completion = nil
    let notify = events
    events = nil
    socket = nil
    session?.invalidateAndCancel()
    session = nil
    if case .failure(let reason) = result { notify?(.closed(reason)) }
    callback?(result)
  }
}
