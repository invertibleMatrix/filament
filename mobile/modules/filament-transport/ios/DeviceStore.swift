import Foundation
import Security

// Only the marker lives in the app container. Keychain items can outlive an uninstall.
struct DeviceStore {
  private let query: [CFString: Any] = [
    kSecClass: kSecClassGenericPassword,
    kSecAttrService: "com.filamentdev.transport",
    kSecAttrAccount: "devices",
    kSecAttrSynchronizable: false,
  ]

  private func prepare() throws {
    let directory = try FileManager.default.url(
      for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    var marker = directory.appendingPathComponent("FilamentTransport.install")
    do {
      _ = try Data(contentsOf: marker)
    } catch CocoaError.fileReadNoSuchFile {
      let status = SecItemDelete(query as CFDictionary)
      guard status == errSecSuccess || status == errSecItemNotFound else { throw TransportFailure.denied }
      try Data().write(to: marker, options: [.atomic, .completeFileProtection])
      var flags = URLResourceValues()
      flags.isExcludedFromBackup = true
      try marker.setResourceValues(flags)
    }
  }

  func load() throws -> [String: Credential] {
    try prepare()
    var read = query
    read[kSecReturnData] = true
    var value: CFTypeRef?
    let status = SecItemCopyMatching(read as CFDictionary, &value)
    if status == errSecItemNotFound { return [:] }
    guard status == errSecSuccess, let data = value as? Data else { throw TransportFailure.denied }
    return try JSONDecoder().decode([String: Credential].self, from: data)
  }

  func save(_ devices: [String: Credential]) throws {
    try prepare()
    if devices.isEmpty {
      let status = SecItemDelete(query as CFDictionary)
      guard status == errSecSuccess || status == errSecItemNotFound else { throw TransportFailure.denied }
      return
    }
    let attributes: [CFString: Any] = [
      kSecValueData: try JSONEncoder().encode(devices),
      kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
    ]
    var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    if status == errSecItemNotFound {
      status = SecItemAdd(query.merging(attributes) { _, value in value } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { throw TransportFailure.denied }
  }
}
