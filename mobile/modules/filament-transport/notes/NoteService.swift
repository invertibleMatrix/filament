import UserNotifications

/// Runs as a note comes, before it is shown, whether the app does or not: what Apple carried is opened with the key this
/// phone made for that machine, and its words stand in place of Apple's. One that does not open is shown as it came, and
/// says only that there is something to see.
final class NoteService: UNNotificationServiceExtension {
  private var show: ((UNNotificationContent) -> Void)?
  private var content: UNMutableNotificationContent?

  override func didReceive(_ request: UNNotificationRequest, withContentHandler show: @escaping (UNNotificationContent) -> Void) {
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent, let told = opened(content.userInfo, NoteKeys().key) else { return show(request.content) }
    (self.show, self.content) = (show, content)
    told.note?.write(content)
    let gone = Set(told.gone)
    takeDown(NoteKeys().key, { show(content) }, where: { gone.contains($0.id) })
  }

  override func serviceExtensionTimeWillExpire() {
    if let content { show?(content) }
  }
}
