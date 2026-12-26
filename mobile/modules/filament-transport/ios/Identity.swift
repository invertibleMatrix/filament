import Foundation

enum TransportFailure: String, Error {
  case denied, trust, offline, overflow, cancel
}

func identifier(_ value: String, limit: Int = 256) throws -> String {
  guard !value.isEmpty, value.utf16.count <= limit,
    !value.unicodeScalars.contains(where: {
      $0.properties.isWhitespace || $0.value < 32 || $0.value == 127 || $0.value == 0xFEFF
    })
  else { throw TransportFailure.denied }
  return value
}

struct PairTarget: Decodable {
  let origin: String
  let fingerprint: String
  let code: String
  let name: String

  func validate() throws -> (URL, String, Data) {
    guard origin.utf8.count <= 2048, origin.hasPrefix("https://"),
      !origin.contains(where: { $0.isWhitespace || "%\\@".contains($0) }),
      let parts = URLComponents(string: origin), let host = parts.host, !host.isEmpty,
      parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
      parts.path.isEmpty || parts.path == "/", (1...65535).contains(parts.port ?? 443),
      !origin.hasSuffix(":"), !origin.hasSuffix(":/"),
      let url = parts.url, url.absoluteString == origin
    else { throw TransportFailure.denied }

    let pin = fingerprint.filter { $0 != ":" && $0 != " " }
    let normalized = code.filter { $0 != "-" && $0 != " " }
    guard pin.range(of: "^[0-9A-Fa-f]{64}$", options: .regularExpression) != nil, pin.utf8.count == 64,
      normalized.range(of: "^[A-Za-z0-9]{8}$", options: .regularExpression) != nil, normalized.utf8.count == 8,
      !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, name.utf8.count <= 256,
      let body = try? JSONEncoder().encode(["code": normalized.uppercased(), "name": name])
    else { throw TransportFailure.denied }
    return (url, pin.lowercased(), body)
  }
}

struct Device: Codable {
  let handle: String
  let machineId: String
  let deviceId: String
}

struct Credential: Codable {
  let device: Device
  let origin: URL
  let spki: String
  let token: String

  // A device token belongs only in the native claim decoder, even if the server echoes it.
  static func containsToken(_ data: Data) -> Bool {
    guard data.range(of: Data("fdt_".utf8)) != nil else { return false }
    return containsToken(String(decoding: data, as: UTF8.self))
  }

  static func containsToken(_ text: String) -> Bool {
    text.contains("fdt_") && text.range(of: "fdt_[A-Za-z0-9_-]{43}", options: .regularExpression) != nil
  }
}

struct Reply {
  let status: Int
  let data: Data

  func decode<T: Decodable>(_ type: T.Type) throws -> T {
    guard data.count <= PinnedCall.identityLimit else { throw TransportFailure.overflow }
    guard status == 200, let result = try? JSONDecoder().decode(type, from: data) else {
      throw TransportFailure.denied
    }
    return result
  }
}

struct Discovery: Decodable {
  let id: String

  enum CodingKeys: String, CodingKey { case id, version = "protocol", protocolLowest }

  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    id = try identifier(values.decode(String.self, forKey: .id)).lowercased()
    let version = values.contains(.version) ? try values.decode(Int.self, forKey: .version) : 1
    let lowest = values.contains(.protocolLowest) ? try values.decode(Int.self, forKey: .protocolLowest) : 1
    guard (1...9_007_199_254_740_991).contains(version), lowest == 1 else { throw TransportFailure.denied }
  }
}

struct Identity: Decodable {
  struct Machine: Decodable { let id: String }
  struct RemoteDevice: Decodable {
    let id: String
    let scope: String
  }
  let machine: Machine
  let device: RemoteDevice
  let token: String?
  let who: String?

  func claimed(origin: URL, spki: String, machineId: String) throws -> Credential {
    guard machine.id.lowercased() == machineId, ["full", "view"].contains(device.scope),
      let token, token.utf8.count == 47,
      token.range(of: "^fdt_[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil
    else { throw TransportFailure.denied }
    let handle = Device(handle: UUID().uuidString, machineId: machineId, deviceId: try identifier(device.id))
    return Credential(device: handle, origin: origin, spki: spki, token: token)
  }

  func verify(_ expected: Device) throws {
    guard who == "device", machine.id.lowercased() == expected.machineId, device.id == expected.deviceId,
      ["full", "view"].contains(device.scope), token == nil
    else { throw TransportFailure.denied }
  }
}
