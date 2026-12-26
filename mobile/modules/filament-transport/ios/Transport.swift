import Foundation

final class Transport: @unchecked Sendable {
  private static let queue: OperationQueue = {
    let queue = OperationQueue()
    queue.maxConcurrentOperationCount = 1
    return queue
  }()

  private let store = DeviceStore()
  private var active: [String: (handle: String?, call: PinnedCall)] = [:]
  private var stopped = false

  private func serialized<T>(_ body: @escaping () throws -> T) async throws -> T {
    try await withCheckedThrowingContinuation { continuation in
      Self.queue.addOperation {
        guard !self.stopped else {
          continuation.resume(throwing: TransportFailure.cancel)
          return
        }
        do {
          continuation.resume(returning: try body())
        } catch {
          continuation.resume(throwing: error as? TransportFailure ?? .denied)
        }
      }
    }
  }

  private func perform(_ request: URLRequest, origin: URL, pin: Pin,
    id: String = UUID().uuidString, handle: String? = nil, limit: Int = PinnedCall.identityLimit
  ) async throws -> (Reply, String) {
    try await withCheckedThrowingContinuation { continuation in
      Self.queue.addOperation {
        guard !self.stopped, self.active[id] == nil,
          handle.map({ (try? self.store.load()[$0]) != nil }) ?? true
        else {
          continuation.resume(throwing: TransportFailure.denied)
          return
        }
        let call = PinnedCall(origin: origin, pin: pin, limit: limit)
        self.active[id] = (handle, call)
        call.start(request, queue: Self.queue) { result in
          self.active.removeValue(forKey: id)
          continuation.resume(with: result.mapError { $0 as Error })
        }
      }
    }
  }

  func pair(_ target: PairTarget) async throws -> Device {
    let (origin, fingerprint, body) = try target.validate()
    let discovery = URLRequest(url: origin.appendingPathComponent(".well-known/filament"))
    let (info, spki) = try await perform(discovery, origin: origin, pin: .leaf(fingerprint))
    let machine = try info.decode(Discovery.self)

    var claim = URLRequest(url: origin.appendingPathComponent("api/remote/claim"))
    claim.httpMethod = "POST"
    claim.httpBody = body
    claim.setValue("application/json", forHTTPHeaderField: "Content-Type")
    let (response, _) = try await perform(claim, origin: origin, pin: .leaf(fingerprint))
    let credential = try response.decode(Identity.self).claimed(origin: origin, spki: spki, machineId: machine.id)

    let me = try APIRequest(method: "GET", path: "/api/remote/me").build(for: credential)
    let (access, _) = try await perform(me, origin: origin, pin: .key(spki))
    try access.decode(Identity.self).verify(credential.device)
    return try await serialized {
      var devices = try self.store.load()
      let previous = devices.values.filter { $0.device.machineId == machine.id && $0.origin == origin }
      for old in previous { devices.removeValue(forKey: old.device.handle) }
      devices[credential.device.handle] = credential
      try self.store.save(devices)
      for old in previous { self.close(handle: old.device.handle) }
      return credential.device
    }
  }

  func devices() async throws -> [Device] {
    try await serialized { try self.store.load().values.map(\.device).sorted { $0.handle < $1.handle } }
  }

  func forget(_ handle: String) async throws {
    try await serialized {
      self.close(handle: handle)
      var devices = try self.store.load()
      if devices.removeValue(forKey: handle) != nil { try self.store.save(devices) }
    }
  }

  private func close(handle: String) {
    for item in active.values where item.handle == handle { item.call.cancel() }
  }

  func request(_ handle: String, id: String, request: APIRequest) async throws -> Reply {
    let credential = try await serialized {
      guard let item = try self.store.load()[handle] else { throw TransportFailure.denied }
      return item
    }
    let urlRequest = try request.build(for: credential)
    let route = request.path.prefix { $0 != "?" }
    let me = route == "/api/remote/me"
    let (reply, _) = try await perform(urlRequest, origin: credential.origin, pin: .key(credential.spki),
      id: identifier(id), handle: handle, limit: me ? PinnedCall.identityLimit : 4 * 1024 * 1024)
    if me && reply.status == 200 { try reply.decode(Identity.self).verify(credential.device) }
    if route == "/api/remote/sign-out", request.method == "POST", (200...299).contains(reply.status) {
      try await forget(handle)
    }
    guard !Credential.containsToken(reply.data) else { throw TransportFailure.denied }
    return reply
  }

  func open(_ handle: String, id: String, stream: StreamSpec, emit: @escaping (StreamEvent) -> Void) async throws {
    _ = try identifier(id)
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      Self.queue.addOperation {
        do {
          guard !self.stopped, self.active[id] == nil, let credential = try self.store.load()[handle] else {
            throw TransportFailure.denied
          }
          let request = try stream.build(for: credential)
          let call = PinnedCall(origin: credential.origin, pin: .key(credential.spki))
          self.active[id] = (handle, call)
          var opening = true
          call.open(request, kind: stream.kind, queue: Self.queue) { event in
            switch event {
            case .open:
              if opening { continuation.resume() }
              opening = false
            case .message:
              break
            case .closed(let reason):
              self.active.removeValue(forKey: id)
              if opening { continuation.resume(throwing: reason) }
            }
            emit(event)
          }
        } catch {
          continuation.resume(throwing: error as? TransportFailure ?? .denied)
        }
      }
    }
  }

  func send(_ id: String, frame: Follow) async throws {
    let text = try frame.text()
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      Self.queue.addOperation {
        guard let call = self.active[id]?.call else {
          return continuation.resume(throwing: TransportFailure.denied)
        }
        call.send(text) { failure in
          if let failure { continuation.resume(throwing: failure) }
          else { continuation.resume() }
        }
      }
    }
  }

  func cancel(_ id: String) {
    Self.queue.addOperation { self.active[id]?.call.cancel() }
  }

  func shutdown() {
    Self.queue.addOperation {
      self.stopped = true
      for item in self.active.values { item.call.cancel() }
    }
  }
}
