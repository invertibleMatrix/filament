import CryptoKit
import Foundation
import Security
import UserNotifications

/// What a machine tells this phone of a chat while the app is out of sight (the computer's services/push). The app and
/// its note service (../../notes) are both built with this file, and with no other of the connection's.
struct Note: Equatable {
  let id: String
  let machine: String
  let chat: String
  let title: String
  let sub: String
  let body: String
  /// Where its two answers go, and what each of them says there. Nil where it is answered in the app.
  let act: Act?

  struct Act: Equatable {
    let path: String
    let allow: Data
    let deny: Data
  }

  /// A chat's name among every machine's.
  var place: String { "\(machine)/\(chat)" }
}

/// What came: a note, and those told before that stand no more.
struct Told: Equatable {
  let note: Note?
  let gone: [String]
}

/// Opens what Apple carried here. Nil for what none of this phone's machines sealed.
func opened(_ carried: [AnyHashable: Any], _ key: (String) -> Data?) -> Told? {
  guard let name = carried["k"] as? String, let words = carried["n"] as? String, let sealed = Data(base64Encoded: words), let key = key(name),
    let box = try? AES.GCM.SealedBox(combined: sealed), let bytes = try? AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: Data(name.utf8)),
    let said = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any]
  else { return nil }
  let gone = said["gone"] as? [String] ?? []
  guard let id = said["id"] as? String, let machine = said["machine"] as? String, let chat = said["chat"] as? String, let title = said["title"] as? String, let body = said["body"] as? String
  else { return Told(note: nil, gone: gone) }
  return Told(note: Note(id: id, machine: machine.lowercased(), chat: chat, title: title, sub: said["sub"] as? String ?? "", body: body, act: act(said["act"])), gone: gone)
}

private func act(_ said: Any?) -> Note.Act? {
  guard let said = said as? [String: Any], let path = said["path"] as? String, path.hasPrefix("/"), let allow = said["allow"] as? [String: Any], let deny = said["deny"] as? [String: Any],
    let yes = try? JSONSerialization.data(withJSONObject: allow), let no = try? JSONSerialization.data(withJSONObject: deny)
  else { return nil }
  return Note.Act(path: path, allow: yes, deny: no)
}

extension Note {
  /// The kinds the system knows: one with its two answers, and every other.
  static let asks = "asks"
  static let says = "says"

  func write(_ content: UNMutableNotificationContent) {
    content.title = title
    content.subtitle = sub
    content.body = body
    content.threadIdentifier = place
    content.categoryIdentifier = act == nil ? Note.says : Note.asks
  }
}

/// Takes what was shown off the phone, where `goes` says so of it.
func takeDown(_ key: @escaping (String) -> Data?, _ done: @escaping () -> Void = {}, where goes: @escaping (Note) -> Bool) {
  let centre = UNUserNotificationCenter.current()
  centre.getDeliveredNotifications { shown in
    let over = shown.filter { opened($0.request.content.userInfo, key)?.note.map(goes) == true }.map(\.request.identifier)
    guard !over.isEmpty else { return done() }
    centre.removeDeliveredNotifications(withIdentifiers: over)
    // It is done as the next question is answered: a note service that ended before would leave them there.
    centre.getDeliveredNotifications { _ in done() }
  }
}

/// The keys the machines seal their notes with, one a pairing, made here and told to that machine alone. The app and its
/// note service both reach them, and no backup or other phone does.
struct NoteKeys {
  /// What a pairing's key goes by, which Apple sees: nothing of the machine is in it.
  static func name(_ device: String) -> String { SHA256.hash(data: Data("note \(device)".utf8)).prefix(8).map { String(format: "%02x", $0) }.joined() }

  private func item(_ name: String) -> [CFString: Any] {
    var item: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "filament.notes", kSecAttrAccount: name, kSecAttrSynchronizable: false]
    item[kSecAttrAccessGroup] = Bundle.main.object(forInfoDictionaryKey: "FilamentNotes") as? String
    return item
  }

  func key(_ name: String) -> Data? {
    var found: CFTypeRef?
    return SecItemCopyMatching(item(name).merging([kSecReturnData: true]) { $1 } as CFDictionary, &found) == errSecSuccess ? found as? Data : nil
  }

  func made(_ name: String) -> Data? {
    if let kept = key(name) { return kept }
    let key = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
    let status = SecItemAdd(item(name).merging([kSecValueData: key, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
    return status == errSecSuccess ? key : nil
  }

  func drop(_ name: String) { SecItemDelete(item(name) as CFDictionary) }
}
