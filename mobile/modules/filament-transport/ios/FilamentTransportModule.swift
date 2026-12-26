import ExpoModulesCore
import Foundation

private extension Device {
  var descriptor: [String: String] {
    ["handle": handle, "machineId": machineId, "deviceId": deviceId]
  }
}

public final class FilamentTransportModule: Module {
  private let transport = Transport()

  private func decode<T: Decodable>(_ type: T.Type, _ values: [String: Any]) throws -> T {
    try JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: values))
  }

  // Expo must never stringify an underlying URL, response, credential or decoder error.
  private func run(_ promise: Promise, _ operation: @escaping () async throws -> Any?) {
    Task {
      do {
        promise.resolve(try await operation())
      } catch {
        let reason = (error as? TransportFailure ?? .denied).rawValue
        promise.reject(reason, "Filament connection failed")
      }
    }
  }

  public func definition() -> ModuleDefinition {
    Name("FilamentTransport")
    Events("stream")
    OnDestroy { self.transport.shutdown() }

    AsyncFunction("pair") { (target: [String: Any], promise: Promise) in
      self.run(promise) {
        try await self.transport.pair(self.decode(PairTarget.self, target)).descriptor
      }
    }

    AsyncFunction("devices") { (promise: Promise) in
      self.run(promise) { try await self.transport.devices().map(\.descriptor) }
    }

    AsyncFunction("forget") { (handle: String, promise: Promise) in
      self.run(promise) {
        try await self.transport.forget(handle)
        return nil
      }
    }

    AsyncFunction("request") { (handle: String, id: String, values: [String: Any], promise: Promise) in
      self.run(promise) {
        let request = try self.decode(APIRequest.self, values)
        let reply = try await self.transport.request(handle, id: id, request: request)
        guard let body = String(data: reply.data, encoding: .utf8) else { throw TransportFailure.denied }
        return ["status": reply.status, "body": body] as [String: Any]
      }
    }

    AsyncFunction("open") { (handle: String, id: String, values: [String: Any], promise: Promise) in
      self.run(promise) {
        let stream = try self.decode(StreamSpec.self, values)
        try await self.transport.open(handle, id: id, stream: stream) { [weak module = self] event in
          var payload = ["id": id]
          switch event {
          case .open:
            payload["type"] = "open"
          case .message(let body):
            payload["type"] = "message"
            payload["body"] = body
          case .closed(let reason):
            payload["type"] = "closed"
            payload["reason"] = reason.rawValue
          }
          module?.sendEvent("stream", payload)
        }
        return nil
      }
    }

    AsyncFunction("send") { (id: String, values: [String: Any], promise: Promise) in
      self.run(promise) {
        try await self.transport.send(id, frame: self.decode(Follow.self, values))
        return nil
      }
    }

    Function("cancel") { (id: String) in
      self.transport.cancel(id)
    }
  }
}
