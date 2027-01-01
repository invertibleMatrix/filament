import ExpoModulesCore
import WebKit

/// What is shown: a page of the app's own, `html`, with the one frame in it that holds what an agent made. `from`: where
/// that is its machine's, the address it is shown from, and `own` the page's path there with no pass. `inside`: what runs
/// in every frame before its own code.
struct PageRecord: Record {
  @Field var html = ""
  @Field var inside = ""
  @Field var from = ""
  @Field var own = ""
}

/// The web view what an agent made is shown in. It keeps nothing once it is gone, connects to its machine where the
/// machine's pin holds and to the sites a page's libraries are on as a browser does, and goes nowhere else: a link is the
/// app's to open. What the frame says comes to the app by way of the page around it, and by no other.
final class PageView: ExpoView, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  private let onSaid = EventDispatcher()
  private let onLink = EventDispatcher()
  private let onAway = EventDispatcher()
  private let onFile = EventDispatcher()
  private let web: WKWebView
  private var page = PageRecord()
  private var files: [ObjectIdentifier: URL] = [:]
  /// How many dialogs it has put up, and whether the person wants no more of them.
  private var dialogs = (shown: 0, over: false)
  /// Where the files it hands over are written first. What the last run of the app left there goes.
  private static let made: URL = {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("made", isDirectory: true)
    try? FileManager.default.removeItem(at: folder)
    return folder
  }()

  /// The web view holds who hears it, which would hold the view.
  private final class Ear: NSObject, WKScriptMessageHandler {
    var heard: ((String) -> Void)?
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      // The frame can say it too: only the page around it is the app's.
      guard message.frameInfo.isMainFrame, let words = message.body as? String, words.utf8.count <= 64 * 1024 else { return }
      heard?(words)
    }
  }

  required init(appContext: AppContext? = nil) {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.allowsInlineMediaPlayback = true
    config.mediaTypesRequiringUserActionForPlayback = .all
    config.preferences.isElementFullscreenEnabled = true
    let ear = Ear()
    config.userContentController.add(ear, name: "filament")
    web = WKWebView(frame: .zero, configuration: config)
    super.init(appContext: appContext)
    ear.heard = { [weak self] in self?.onSaid(["words": $0]) }
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsLinkPreview = false
    web.isOpaque = false
    web.backgroundColor = .clear
    web.scrollView.backgroundColor = .clear
    web.scrollView.bounces = false
    web.scrollView.contentInsetAdjustmentBehavior = .never
    addSubview(web)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    web.frame = bounds
  }

  func show(_ next: PageRecord) {
    page = next
    dialogs = (0, false)
    let scripts = web.configuration.userContentController
    scripts.removeAllUserScripts()
    if !next.inside.isEmpty { scripts.addUserScript(WKUserScript(source: next.inside, injectionTime: .atDocumentStart, forMainFrameOnly: false)) }
    web.loadHTMLString(next.html, baseURL: URL(string: next.from))
  }

  /// Says something to the page around the frame, as JSON.
  func tell(_ words: String) { around("tell(JSON.parse(words))", words) }
  private func around(_ does: String, _ words: String) { web.callAsyncJavaScript(does, arguments: ["words": words], in: nil, in: .page) }

  // Where it goes.

  /// Whether that address is the page's own, or one under it.
  private func own(_ url: URL) -> Bool {
    guard !page.from.isEmpty, let from = URL(string: page.from), url.scheme == "https", url.host?.lowercased() == from.host?.lowercased(), url.port ?? 443 == from.port ?? 443 else { return false }
    return (url.path + "/").hasPrefix(page.own)
  }
  private func passed(_ url: URL) -> Bool { own(url) && url.path.hasPrefix(page.own + "~") }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url else { return decisionHandler(.cancel) }
    if action.shouldPerformDownload { return decisionHandler(.download) }
    // A window of its own is asked for next, and comes to a link.
    guard let frame = action.targetFrame else { return decisionHandler(.allow) }
    // The app's own page alone, which comes from no address: the frame in it can lead it nowhere.
    if frame.isMainFrame { return decisionHandler(action.navigationType == .other ? .allow : .cancel) }
    if url.scheme == "about" || url.scheme == "blob" { return decisionHandler(.allow) }
    if passed(url) { return decisionHandler(.allow) }
    decisionHandler(.cancel)
    // Led to its address with no pass: the one it had is over. A link may be pressed by the page itself.
    if own(url) { onAway(["why": "ended"]) } else if action.navigationType == .linkActivated { around("link(words)", url.absoluteString) }
  }

  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void) {
    // Of a document in a frame the phone draws the first page alone.
    decisionHandler(response.canShowMIMEType && response.response.mimeType != "application/pdf" ? .allow : .download)
  }

  func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    // Asked for only by a press. One of its own files is shown where it is.
    if let url = action.request.url { passed(url) ? around("go(words)", url.absoluteString) : onLink(["url": url.absoluteString]) }
    return nil
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { onAway(["why": "cut"]) }

  // Who answers.

  private func check(_ challenge: URLAuthenticationChallenge, _ done: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    let at = challenge.protectionSpace
    guard at.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = at.serverTrust else { return done(.rejectProtectionSpace, nil) }
    guard let pin = Pages.shared.pin(at.host, at.port) else { return done(.performDefaultHandling, nil) }
    guard pin.seen(trust) != nil else {
      onAway(["why": "trust"])
      return done(.cancelAuthenticationChallenge, nil)
    }
    done(.useCredential, URLCredential(trust: trust))
  }

  func webView(
    _ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping @MainActor @Sendable (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) { check(challenge) { completionHandler($0, $1) } }

  func download(
    _ download: WKDownload, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping @MainActor @Sendable (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) { check(challenge) { completionHandler($0, $1) } }

  // What it hands over: a file the page made, or one of its own.

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping @MainActor @Sendable (URL?) -> Void) {
    let folder = PageView.made.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent((suggestedFilename as NSString).lastPathComponent)
    files[ObjectIdentifier(download)] = file
    completionHandler(file)
  }
  func downloadDidFinish(_ download: WKDownload) { onFile(["file": files.removeValue(forKey: ObjectIdentifier(download))?.absoluteString ?? ""]) }
  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    if let file = files.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
    onFile(["file": ""])
  }

  // What it asks with the phone's own dialogs, which cover the way out of it: after the first the person can have no
  // more. `with`: what stands in the field, where there is one.

  private func ask(_ words: String, asks: Bool, with text: String? = nil, _ done: @escaping @MainActor (String?) -> Void) {
    guard !dialogs.over, window != nil, let over = appContext?.utilities?.currentViewController(), over.presentedViewController == nil, !over.isBeingDismissed else { return done(nil) }
    dialogs.shown += 1
    let alert = UIAlertController(title: nil, message: words, preferredStyle: .alert)
    if let text { alert.addTextField { $0.text = text } }
    if asks { alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done(nil) }) }
    alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in done(alert?.textFields?.first?.text ?? "") })
    if dialogs.shown > 1 {
      alert.addAction(UIAlertAction(title: "Show no more of these", style: .destructive) { [weak self] _ in
        self?.dialogs.over = true
        done(nil)
      })
    }
    over.present(alert, animated: true)
  }

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
    ask(message, asks: false) { _ in completionHandler() }
  }
  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
    ask(message, asks: true) { completionHandler($0 != nil) }
  }
  func webView(
    _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping @MainActor @Sendable (String?) -> Void
  ) { ask(prompt, asks: true, with: defaultText ?? "") { completionHandler($0) } }
}
