import CryptoKit
import Foundation
import Security

/// The app's own folder, left out of the phone's backups: another phone could open none of it.
struct PrivateFile: Shelf {
  private func place() throws -> URL {
    try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("filament.machines.json")
  }

  /// A folder of the same kind, for the files the app's script keeps.
  static func folder() throws -> URL {
    var place = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("store", isDirectory: true)
    try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
    var kept = URLResourceValues()
    kept.isExcludedFromBackup = true
    try place.setResourceValues(kept)
    return place
  }

  func read() throws -> Data? {
    let file = try place()
    return FileManager.default.fileExists(atPath: file.path) ? try Data(contentsOf: file) : nil
  }

  func write(_ bytes: Data) throws {
    var file = try place()
    try bytes.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    var kept = URLResourceValues()
    kept.isExcludedFromBackup = true
    try file.setResourceValues(kept)
  }
}

/// A key in this phone's keychain, which goes to no other phone. One that is gone is made anew as something is sealed:
/// what the old one sealed stays shut.
struct KeychainKey: Seal {
  private let item: [CFString: Any] = [
    kSecClass: kSecClassGenericPassword, kSecAttrService: "filament.machines", kSecAttrAccount: "key", kSecAttrSynchronizable: false,
  ]

  /// Nil where there is none; one that is out of reach for now is thrown, and never made anew.
  private func kept() throws -> SymmetricKey? {
    var found: CFTypeRef?
    let status = SecItemCopyMatching(item.merging([kSecReturnData: true]) { $1 } as CFDictionary, &found)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let bytes = found as? Data else { throw Fault("locked", "The key is out of reach") }
    return SymmetricKey(data: bytes)
  }

  private func made() throws -> SymmetricKey {
    let key = SymmetricKey(size: .bits256)
    let bytes = key.withUnsafeBytes { Data($0) }
    let status = SecItemAdd(item.merging([kSecValueData: bytes, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
    guard status == errSecSuccess else { throw Fault("unsaved", "The key could not be kept") }
    return key
  }

  func close(_ words: Data, about: Data) throws -> Data {
    guard let box = try AES.GCM.seal(words, using: kept() ?? made(), authenticating: about).combined else { throw Fault("unsaved", "Not sealed") }
    return box
  }

  func open(_ sealed: Data, about: Data) throws -> Data {
    guard let key = try kept() else { throw Fault("locked", "The key is gone") }
    return try AES.GCM.open(AES.GCM.SealedBox(combined: sealed), using: key, authenticating: about)
  }
}
