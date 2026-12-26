import Foundation

struct APIRequest: Decodable {
  let method: String
  let path: String
  var body: String?
  var tab: String?
  var take: String?

  static func header(_ value: String, limit: Int) throws -> String {
    guard (1...limit).contains(value.utf8.count), value.utf8.allSatisfy({ (33...126).contains($0) })
    else { throw TransportFailure.denied }
    return value
  }

  func build(for credential: Credential) throws -> URLRequest {
    let route = String(path.prefix { $0 != "?" })
    let turn = method == "guardedTurn" || method == "cardTurn"
    let recall = method == "recallSteer"
    let guarded = turn || recall || method == "writerPost" || method == "writerPatch"
    let httpMethod = recall ? "DELETE" : method == "writerPatch" ? "PATCH" : guarded ? "POST" : method
    guard ["GET", "POST", "PUT", "PATCH", "DELETE"].contains(httpMethod),
      path.hasPrefix("/api/"), !path.contains("#"), !path.contains("\\"),
      let decoded = route.removingPercentEncoding, !decoded.contains("%"),
      !decoded.contains("\\"), !decoded.contains("?"), !decoded.contains("#"),
      !decoded.contains("//"), !decoded.lowercased().contains("/remote/claim"),
      !decoded.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }),
      !decoded.unicodeScalars.contains(where: { $0.value < 32 || $0.value == 127 }),
      !decoded.lowercased().hasPrefix("/api/remote/") || route == "/api/remote/me"
        || route == "/api/remote/sign-out",
      let url = URL(string: path, relativeTo: credential.origin)?.absoluteURL,
      url.scheme == "https", url.host == credential.origin.host, url.port == credential.origin.port,
      url.user == nil, url.password == nil, url.fragment == nil
    else { throw TransportFailure.denied }

    var request = URLRequest(url: url)
    request.httpMethod = httpMethod
    request.setValue("Bearer " + credential.token, forHTTPHeaderField: "Authorization")
    if let tab { request.setValue(try Self.header(tab, limit: 80), forHTTPHeaderField: "x-filament-tab") }
    if guarded {
      let allowed = turn ? "^/api/sessions/[^/]+/turns$"
        : recall ? "^/api/runs/[^/]+/steer/s[0-9]+-[a-z0-9]{1,10}$"
        : method == "writerPatch" ? "^/api/sessions/[^/]+/settings$"
        : "^/api/(runs/[^/]+/steer|sessions/[^/]+/(asks/[^/]+/answer|archive|detach|child|fork|switch|btw|rewind|rewind/undo|move|move/back|compact|compactions/[1-9][0-9]*/undo|subagents/[^/]+/(message|stop|follow-up|send|apply|detach)))$"
      guard tab != nil, take == nil, body != nil, path == route,
        decoded.range(of: allowed, options: .regularExpression) != nil
      else { throw TransportFailure.denied }
      request.setValue("held", forHTTPHeaderField: "x-filament-writer")
      if method == "cardTurn" {
        struct Decision: Decodable { let card, sendId: String; let commands, allow: Bool }
        guard let body, let decision = try? JSONDecoder().decode(Decision.self, from: Data(body.utf8)),
          !decision.commands, !decision.card.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !decision.sendId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else { throw TransportFailure.denied }
      }
      if method == "guardedTurn" { request.setValue("none", forHTTPHeaderField: "x-filament-asks") }
    }
    if let take {
      guard tab != nil, method != "GET" else { throw TransportFailure.denied }
      request.setValue(try Self.header(take, limit: 200), forHTTPHeaderField: "x-filament-take")
    }
    if let body {
      guard method != "GET" else { throw TransportFailure.denied }
      request.httpBody = Data(body.utf8)
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    return request
  }
}
