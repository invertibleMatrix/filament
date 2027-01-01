import ExpoModulesCore
import UIKit
import UserNotifications

/// How long a note's answer may take: the phone gives an app it woke some 30 seconds.
private let answerMost = 25.0

/// What the person is told while the app is out of sight, on the app's own side of it: whether they let it, where Apple
/// finds this phone, what was pressed on a note, and which of those shown stand no more. All of it on the main queue.
final class Notes: NSObject, UNUserNotificationCenterDelegate {
  static let shared = Notes()
  private let centre = UNUserNotificationCenter.current()
  private let keys = NoteKeys()
  private var token: String?
  private var waiting: [(String?) -> Void] = []
  /// The chat a pressed note is of, until the app has taken it there.
  private var pressed: Note?
  /// Tells the app that one was pressed.
  var heard: (() -> Void)?
  /// The chat on screen: what happens there is seen.
  var showing = ""

  /// Where Apple reaches this app. One put on the phone by Xcode carries the profile it was signed with, which says so;
  /// one from the App Store or TestFlight carries none.
  private static let env: String = {
    #if targetEnvironment(simulator)
      return "sandbox"
    #else
      guard let file = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"), let bytes = try? Data(contentsOf: file),
        let from = bytes.range(of: Data("<plist".utf8)), let to = bytes.range(of: Data("</plist>".utf8)),
        let said = try? PropertyListSerialization.propertyList(from: bytes[from.lowerBound..<to.upperBound], format: nil) as? [String: Any],
        let rights = said["Entitlements"] as? [String: Any]
      else { return "production" }
      return rights["aps-environment"] as? String == "development" ? "sandbox" : "production"
    #endif
  }()
  /// The team the app is signed by, whose push key reaches it: what its keychain's shared name begins with.
  private static let team = (Bundle.main.object(forInfoDictionaryKey: "FilamentNotes") as? String)?.split(separator: ".").first.map(String.init) ?? ""

  func start() {
    centre.delegate = self
    let answers = [("allow", "Allow", UNNotificationActionOptions.authenticationRequired), ("deny", "Deny", [.authenticationRequired, .destructive])]
      .map { UNNotificationAction(identifier: $0.0, title: $0.1, options: $0.2) }
    centre.setNotificationCategories([
      UNNotificationCategory(identifier: Note.asks, actions: answers, intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: "A chat needs you"),
      UNNotificationCategory(identifier: Note.says, actions: [], intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: "Something new in a chat"),
    ])
    may { if $0 == "yes" { UIApplication.shared.registerForRemoteNotifications() } }
  }

  /// Whether the person lets the app tell them: `yes`, `no`, or `ask` where they were not asked yet.
  func may(_ done: @escaping (String) -> Void) {
    centre.getNotificationSettings { now in
      let may = now.authorizationStatus == .notDetermined ? "ask" : now.authorizationStatus == .denied ? "no" : "yes"
      DispatchQueue.main.async { done(may) }
    }
  }

  func ask(_ done: @escaping (Bool) -> Void) {
    centre.requestAuthorization(options: [.alert, .sound]) { yes, _ in
      DispatchQueue.main.async {
        if yes { UIApplication.shared.registerForRemoteNotifications() }
        done(yes)
      }
    }
  }

  func took(_ token: Data?) {
    if let token { self.token = token.map { String(format: "%02x", $0) }.joined() }
    let all = waiting
    waiting = []
    all.forEach { $0(self.token) }
  }

  /// This phone as a machine is told of it, once Apple has said where it is found; nil where it says nothing.
  func phone(_ done: @escaping (PushPhone?) -> Void) {
    let said = { (token: String?) in done(token.map { PushPhone(token: $0, env: Notes.env, topic: Bundle.main.bundleIdentifier ?? "", team: Notes.team) }) }
    if let token { return said(token) }
    waiting.append(said)
    UIApplication.shared.registerForRemoteNotifications()
    DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in self?.took(nil) }
  }

  /// The chat of the note that was pressed last, once.
  func take() -> [String: String]? {
    defer { pressed = nil }
    return pressed.map { ["machine": $0.machine, "chat": $0.chat] }
  }

  /// Of a machine's, those alone stand.
  func stand(_ machine: String, _ ids: Set<String>) { takeDown(keys.key) { $0.machine == machine && !ids.contains($0.id) } }

  func gone(_ carried: [AnyHashable: Any], _ done: @escaping () -> Void) {
    let gone = Set(opened(carried, keys.key)?.gone ?? [])
    takeDown(keys.key, done) { gone.contains($0.id) }
  }

  func userNotificationCenter(_ centre: UNUserNotificationCenter, willPresent one: UNNotification, withCompletionHandler show: @escaping (UNNotificationPresentationOptions) -> Void) {
    let note = opened(one.request.content.userInfo, keys.key)?.note
    show(note != nil && note?.place == showing ? [] : [.banner, .list])
  }

  func userNotificationCenter(_ centre: UNUserNotificationCenter, didReceive press: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    let content = press.notification.request.content
    guard let note = opened(content.userInfo, keys.key)?.note else { return done() }
    switch press.actionIdentifier {
    case "allow": answer(note, note.act?.allow, content, done)
    case "deny": answer(note, note.act?.deny, content, done)
    case UNNotificationDefaultActionIdentifier:
      pressed = note
      heard?()
      done()
    default: done()
    }
  }

  /// Gives the person's answer, by a connection of its own: the app may have been woken for this alone. What did not
  /// reach its machine, or came too late there, is said in its place.
  private func answer(_ note: Note, _ words: Data?, _ content: UNNotificationContent, _ done: @escaping () -> Void) {
    guard let act = note.act, let words else { return done() }
    var task = UIBackgroundTaskIdentifier.invalid
    let transport = Transport(book: Book(PrivateFile(), KeychainKey()), files: FileManager.default.temporaryDirectory) { _ in }
    let end = { (why: String?) in
      guard task != .invalid else { return }
      transport.close()
      if let why, let said = content.mutableCopy() as? UNMutableNotificationContent {
        said.body = why
        said.categoryIdentifier = Note.says
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: said, trigger: nil))
      }
      done()
      UIApplication.shared.endBackgroundTask(task)
      task = .invalid
    }
    let lost = "Your answer did not get there. Open the chat to answer."
    task = UIApplication.shared.beginBackgroundTask { end(lost) }
    DispatchQueue.main.asyncAfter(deadline: .now() + answerMost) { end(lost) }
    transport.answer(note.machine, path: "/api" + act.path, words) { result in
      DispatchQueue.main.async {
        switch result {
        case .success(let reply) where reply.status < 300: end(nil)
        case .success(let reply) where reply.status == 404 || reply.status == 409: end("It was answered already, or its chat went on.")
        default: end(lost)
        }
      }
    }
  }
}

/// What the system says to the app of its notes, from its start on, its script running or not.
public final class NotesDelegate: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    Notes.shared.start()
    return true
  }

  public func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) { Notes.shared.took(token) }

  public func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) { Notes.shared.took(nil) }

  public func application(_ application: UIApplication, didReceiveRemoteNotification carried: [AnyHashable: Any], fetchCompletionHandler done: @escaping (UIBackgroundFetchResult) -> Void) {
    Notes.shared.gone(carried) { done(.newData) }
  }
}
