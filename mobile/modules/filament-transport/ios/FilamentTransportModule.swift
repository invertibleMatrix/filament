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
    Events("socket", "note")
    OnCreate { DispatchQueue.main.async { Notes.shared.heard = { [weak self] in self?.sendEvent("note", [:]) } } }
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
    AsyncFunction("page") { (id: String, machine: String, origin: String, page: String, promise: Promise) in
      self.transport.page(id, machine, origin: origin, page, promise.settle { url, status -> [String: Any?] in ["url": url?.absoluteString, "status": status] })
    }
    AsyncFunction("cancel") { (id: String) in self.transport.cancel(id) }
    AsyncFunction("refresh") { self.transport.refresh() }

    Constant("pages") { true }
    View(PageView.self) {
      Events("onSaid", "onLink", "onAway", "onFile")
      Prop("page") { (view: PageView, page: PageRecord) in view.show(page) }
      AsyncFunction("tell") { (view: PageView, words: String) in view.tell(words) }
    }

    Constant("casts") { true }
    View(CastView.self) {
      Events("onShown", "onSeen", "onLost")
      Prop("cast") { (view: CastView, key: String) in view.show(key) }
    }

    Constant("notes") { true }
    AsyncFunction("mayTell") { (promise: Promise) in Notes.shared.may { promise.resolve($0) } }.runOnQueue(.main)
    AsyncFunction("askToTell") { (promise: Promise) in Notes.shared.ask { promise.resolve($0) } }.runOnQueue(.main)
    AsyncFunction("tellMe") { (id: String, machine: String, origin: String, wants: [String: Bool]?, promise: Promise) in
      let tell = { (phone: PushPhone?) in self.transport.tell(id, machine, origin: origin, phone, wants: wants ?? [:], promise.settle { $0.said }) }
      if wants == nil { return tell(nil) }
      Notes.shared.phone { phone in
        if let phone { tell(phone) } else { promise.reject("unreachable", "Apple did not say where it finds this phone") }
      }
    }.runOnQueue(.main)
    AsyncFunction("notesStand") { (machine: String, ids: [String]) in Notes.shared.stand(machine, Set(ids)) }.runOnQueue(.main)
    AsyncFunction("chatShown") { (chat: String) in Notes.shared.showing = chat }.runOnQueue(.main)
    AsyncFunction("noteOpened") { Notes.shared.take() }.runOnQueue(.main)
  }
}
