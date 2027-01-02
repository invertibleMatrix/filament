package com.filamentdev.transport

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.Dialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.net.http.SslCertificate
import android.net.http.SslError
import android.os.Build
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import androidx.webkit.ScriptHandler
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.io.IOException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.UUID
import kotlin.concurrent.thread
import org.json.JSONObject

/** The most the page may say at once. */
private const val WORDS_MOST = 64 * 1024
/** What the phone's own choice of files is asked for by. */
private const val CHOOSE = 7391

/**
 * What is shown: a page of the app's own, `html`, with the one frame in it that holds what an agent made. `from`: where
 * that is its machine's, the address it is shown from, and `own` the page's path there with no pass. `inside`: what runs
 * in every frame before its own code.
 */
class PageRecord : Record {
  @Field val html: String = ""
  @Field val inside: String = ""
  @Field val from: String = ""
  @Field val own: String = ""

  private val at by lazy { Uri.parse(from) }
  /** Whether that address is the page's own, or one under it. */
  internal fun owns(url: Uri) =
    from.isNotEmpty() && url.scheme == "https" && url.host.equals(at.host, true) && url.portOr443 == at.portOr443 && "${url.encodedPath}/".startsWith(own)
  /** Whether it is so, with a pass in it. */
  internal fun passes(url: Uri) = owns(url) && url.encodedPath!!.startsWith("$own~")
}

private val Uri.portOr443 get() = if (port == -1) 443 else port

/**
 * The web view what an agent made is shown in. It keeps nothing once it is gone, connects to its machine where the
 * machine's pin holds and to the sites a page's libraries are on as a browser does, and goes nowhere else: a link is the
 * app's to open. What the frame says comes to the app by way of the page around it, and by no other.
 */
@SuppressLint("ViewConstructor", "SetJavaScriptEnabled")
class PageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onSaid by EventDispatcher()
  private val onLink by EventDispatcher()
  private val onAway by EventDispatcher()
  private val onFile by EventDispatcher()
  private var web: WebView? = null
  private var inside: ScriptHandler? = null
  /** Read off the main thread too. */
  @Volatile private var page = PageRecord()
  /** What the file is called whose bytes come next. */
  private var naming: String? = null
  /** How many dialogs it has put up, and whether the person wants no more of them. */
  private var dialogs = 0
  private var silent = false
  /** What it shows over the whole phone. */
  private var whole: Dialog? = null

  private fun made() = WebView(context).apply {
    setBackgroundColor(Color.TRANSPARENT)
    overScrollMode = OVER_SCROLL_NEVER
    CookieManager.getInstance().setAcceptCookie(false)
    settings.apply {
      javaScriptEnabled = true
      useWideViewPort = true
      textZoom = 100
      builtInZoomControls = true
      displayZoomControls = false
      allowFileAccess = false
      allowContentAccess = false
      // A link to a site without TLS is the app's to open too: refused here, no one would hear of it. None is loaded: what leads
      // there is stopped below, and Android lets the app send nothing in the clear.
      mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
      setSupportMultipleWindows(true)
    }
    webViewClient = Ways()
    webChromeClient = Asks()
    // A document the phone draws none of in a page: a PDF, an archive.
    setDownloadListener { url, _, disposition, type, _ ->
      if (page.passes(Uri.parse(url))) around("bring(words.url,words.name)", JSONObject().put("url", url).put("name", URLUtil.guessFileName(url, disposition, type)).toString()) else onFile(mapOf("file" to ""))
    }
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
      // The frame can say it too: only the page around it is the app's.
      WebViewCompat.addWebMessageListener(this, "filamentPhone", setOf("*")) { _, message, _, isMainFrame, _ -> if (isMainFrame) hear(message) }
    }
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = lay()
  /** React Native lays out none but its own. */
  private fun lay() {
    web?.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
    web?.layout(0, 0, width, height)
  }

  fun show(next: PageRecord) {
    page = next
    dialogs = 0
    silent = false
    naming = null
    val web = web ?: made().also {
      web = it
      // One as high as what it holds gives its page no height to lay itself out in.
      addView(it, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
      lay()
    }
    inside?.remove()
    inside = if (next.inside.isNotEmpty() && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(web, next.inside, setOf("*")) else null
    web.loadDataWithBaseURL(next.from.ifEmpty { null }, next.html, "text/html", "utf-8", null)
  }

  /** The web view is over, and what it kept with it. */
  fun end() {
    whole?.cancel()
    web?.run {
      removeView(this)
      clearCache(true)
      destroy()
    }
    web = null
    inside = null
  }

  /** Says something to the page around the frame, as JSON. */
  fun tell(words: String) = around("tell(words)", words)
  /** `words`: JSON. */
  private fun around(does: String, words: String) { web?.evaluateJavascript("(function(words){$does})(JSON.parse(${JSONObject.quote(words)}))", null) }

  // What the page around the frame says: words for the app, or a file the frame made, first its name and then its bytes.

  private fun hear(message: WebMessageCompat) {
    if (message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
      val name = naming ?: return
      naming = null
      val bytes = message.arrayBuffer
      thread {
        val file = try { File(File(folder(context), UUID.randomUUID().toString()).apply { mkdirs() }, named(name)).apply { writeBytes(bytes) } } catch (_: IOException) { null }
        post { onFile(mapOf("file" to (file?.let { Uri.fromFile(it).toString() } ?: ""))) }
      }
      return
    }
    val words = message.data ?: return
    if (words.startsWith("{\"file\":")) {
      naming = JSONObject(words).optString("file").ifEmpty { null }
      if (naming == null) onFile(mapOf("file" to ""))
    } else if (words.toByteArray().size <= WORDS_MOST) onSaid(mapOf("words" to words))
  }

  // Where it goes, and who answers there.

  private inner class Ways : WebViewClient() {
    /** The web view asks of an address in the frame here alone, and off the main thread. What is refused leaves the frame as it was. */
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
      // The app's own page is asked for so too, by an address of data.
      if (!request.leads || if (request.isForMainFrame) request.url.scheme == "data" || request.url.scheme == "about" else page.passes(request.url)) return null
      post { left(request) }
      return WebResourceResponse("text/plain", "utf-8", 204, "No Content", emptyMap(), ByteArray(0).inputStream())
    }

    /** The app's own page alone is the whole view, which comes from no address: the frame in it can lead it nowhere. */
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
      request.isForMainFrame || request.url.scheme.let { it != "about" && it != "blob" }

    private fun left(request: WebResourceRequest) {
      if (request.isForMainFrame) return
      // Led to its address with no pass: the one it had is over. A link may be pressed by the page itself.
      if (page.owns(request.url)) onAway(mapOf("why" to "ended")) else if (request.hasGesture()) around("link(words)", JSONObject.quote(request.url.toString()))
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
      // The machine led it from a pass that is over to where one is asked for, which this phone's web view has nothing for.
      if (!request.isForMainFrame && request.leads && page.owns(request.url) && response.statusCode == 403) onAway(mapOf("why" to "ended"))
    }

    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
      val at = Uri.parse(error.url)
      val pin = Pages.pin(at.host ?: "", at.portOr443) ?: return handler.cancel()
      if (certificate(error.certificate)?.let(pin::seen) != null) return handler.proceed()
      handler.cancel()
      onAway(mapOf("why" to "trust"))
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      end()
      onAway(mapOf("why" to "cut"))
      return true
    }
  }

  // What it asks with the phone's own dialogs, which cover the way out of it: after the first the person can have no
  // more. `text`: what stands in the field, where there is one.

  private fun ask(words: String, asks: Boolean, text: String? = null, done: (String?) -> Unit): Boolean {
    val over = appContext.currentActivity
    if (silent || over == null || over.isFinishing || !isAttachedToWindow) {
      done(null)
      return true
    }
    dialogs++
    val field = text?.let { EditText(over).apply { setText(it) } }
    val alert = AlertDialog.Builder(over).setMessage(words).setView(field).setOnCancelListener { done(null) }
      .setPositiveButton("OK") { _, _ -> done(field?.text?.toString() ?: "") }
    if (asks) alert.setNegativeButton("Cancel") { _, _ -> done(null) }
    if (dialogs > 1) alert.setNeutralButton("Show no more of these") { _, _ ->
      silent = true
      done(null)
    }
    alert.show()
    return true
  }

  private inner class Asks : WebChromeClient() {
    override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult) = ask(message, false) { result.confirm() }
    override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult) = ask(message, true) { if (it == null) result.cancel() else result.confirm() }
    override fun onJsPrompt(view: WebView, url: String, message: String, text: String?, result: JsPromptResult) = ask(message, true, text ?: "") { if (it == null) result.cancel() else result.confirm(it) }
    /** Nothing holds the person in it. */
    override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean {
      result.confirm()
      return true
    }

    /** A window of its own, asked for by a press: its address comes as it is led there. One of its own files is shown where it is. */
    override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: Message): Boolean {
      if (!isUserGesture) return false
      val passing = WebView(view.context)
      fun led(url: Uri) {
        passing.stopLoading()
        passing.post { passing.destroy() }
        if (page.passes(url)) around("go(words)", JSONObject.quote(url.toString())) else onLink(mapOf("url" to url.toString()))
      }
      passing.webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
          led(request.url)
          return true
        }
      }
      (result.obj as WebView.WebViewTransport).webView = passing
      result.sendToTarget()
      return true
    }

    override fun onShowCustomView(view: View, callback: CustomViewCallback) {
      val over = appContext.currentActivity ?: return callback.onCustomViewHidden()
      whole = Dialog(over, android.R.style.Theme_Black_NoTitleBar_Fullscreen).apply {
        setContentView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setOnCancelListener { callback.onCustomViewHidden() }
        show()
      }
    }
    override fun onHideCustomView() {
      whole?.dismiss()
      whole = null
    }

    override fun onShowFileChooser(view: WebView, done: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
      val over = appContext.currentActivity ?: return false
      choosing?.onReceiveValue(null)
      choosing = done
      return try {
        over.startActivityForResult(params.createIntent(), CHOOSE)
        true
      } catch (_: ActivityNotFoundException) {
        choosing = null
        false
      }
    }
  }

  internal companion object {
    /** Who waits for files the person chooses: one at a time, as the phone asks. */
    private var choosing: ValueCallback<Array<Uri>>? = null
    fun chose(request: Int, result: Int, data: Intent?) {
      if (request != CHOOSE) return
      choosing?.onReceiveValue(if (result == Activity.RESULT_OK) WebChromeClient.FileChooserParams.parseResult(result, data) else null)
      choosing = null
    }

    private var made: File? = null
    /** Where the files it hands over are written first. What the last run of the app left there goes. */
    @Synchronized private fun folder(context: Context) = made ?: File(context.cacheDir, "made").also {
      it.deleteRecursively()
      made = it
    }
    private fun named(name: String) = name.substringAfterLast('/').replace(Regex("[\\\\:*?\"<>|\\p{Cntrl}]"), "_").takeLast(120).trim().trimStart('.').ifEmpty { "file" }

    /** Whether it asks for a page to be shown, and not for something in one: only the web view itself asks so. */
    private val WebResourceRequest.leads get() = isForMainFrame || requestHeaders.any { (name, value) -> name.equals("accept", true) && value.startsWith("text/html,application/xhtml+xml") }

    private fun certificate(shown: SslCertificate): X509Certificate? =
      if (Build.VERSION.SDK_INT >= 29) shown.x509Certificate
      else SslCertificate.saveState(shown).getByteArray("x509-certificate")?.let { CertificateFactory.getInstance("X.509").generateCertificate(it.inputStream()) as X509Certificate }
  }
}
