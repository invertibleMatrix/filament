import ExpoModulesCore
import Foundation
import UIKit

struct TargetRecord: Record {
  @Field var origin = ""
  @Field var print: String?
  var target: Target { Target(origin: origin, print: print) }
}

struct AskRecord: Record {
  @Field var origin = ""
  @Field var method = "GET"
  @Field var path = ""
  @Field var headers: [String: String] = [:]
  @Field var body: String?
  @Field var carries: [String: URL] = [:]
  @Field var limit = 30_000
  @Field var file = false
  @Field var head = false
  var ask: Ask { Ask(origin: origin, method: method, path: path, headers: headers, body: body, carries: carries, limit: limit, file: file, head: head) }
}

extension Machine {
  fileprivate func said(open: Bool) -> [String: Any] {
    ["id": id, "device": device, "scope": scope, "name": name, "origins": origins, "locked": !open]
  }
}

extension Reply {
  fileprivate var said: [String: Any?] { ["status": status, "headers": headers, "body": body, "file": file?.absoluteString] }
}

extension Promise {
  fileprivate func settle<T>(_ said: @escaping (T) -> Any?) -> (Result<T, Fault>) -> Void {
    { result in
      switch result {
      case .success(let value): self.resolve(said(value))
      case .failure(let fault): self.reject(fault.reason, fault.message)
      }
    }
  }
}

/// The connection, as index.ts names it. Its functions run one after another, so a stop never comes before what it stops.
public final class FilamentTransportModule: Module {
  private lazy var transport = Transport(
    book: Book(PrivateFile(), KeychainKey()),
    files: FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("machines", isDirectory: true)
  ) { [weak self] in self?.sendEvent("socket", $0) }

  public func definition() -> ModuleDefinition {
    Name("FilamentTransport")
    Events("socket")
    OnDestroy { self.transport.close() }

    Constant("lines") { true }
    Constant("folder") { try? PrivateFile.folder().path }
    AsyncFunction("phone") { UIDevice.current.name }.runOnQueue(.main)
    AsyncFunction("certificate") { (id: String, origin: String, promise: Promise) in
      self.transport.certificate(id, origin, promise.settle { $0 })
    }
    AsyncFunction("look") { (id: String, target: TargetRecord, promise: Promise) in
      self.transport.look(id, target.target, promise.settle { $0.said })
    }
    AsyncFunction("pair") { (id: String, target: TargetRecord, code: String, name: String, promise: Promise) in
      self.transport.pair(id, target.target, code: code, name: name, promise.settle { end -> [String: Any?] in
        switch end {
        case .machine(let machine): return ["machine": machine.said(open: true), "refused": nil]
        case .refused(let reply): return ["machine": nil, "refused": reply.said]
        }
      })
    }
    AsyncFunction("machines") { (promise: Promise) in
      self.transport.machines(promise.settle { $0.map { machine, open in machine.said(open: open) } })
    }
    AsyncFunction("keep") { (machine: String, origins: [String], print: String?, promise: Promise) in
      self.transport.keep(machine, origins: origins, print: print, promise.settle { machine, open in machine.said(open: open) })
    }
    AsyncFunction("forget") { (machine: String, promise: Promise) in
      self.transport.forget(machine, promise.settle { _ in nil })
    }
    AsyncFunction("request") { (id: String, machine: String, ask: AskRecord, promise: Promise) in
      self.transport.request(id, machine, ask.ask, promise.settle { $0.said })
    }
    AsyncFunction("connect") { (id: String, machine: String, origin: String, path: String) in
      self.transport.connect(id, machine, origin: origin, path: path)
    }
    AsyncFunction("send") { (id: String, text: String, promise: Promise) in
      self.transport.send(id, text, promise.settle { _ in nil })
    }
    AsyncFunction("cancel") { (id: String) in self.transport.cancel(id) }
    AsyncFunction("refresh") { self.transport.refresh() }
  }
}
