package com.filamentdev.jetbrains

import com.intellij.ide.BrowserUtil
import com.intellij.ide.ui.LafManagerListener
import com.intellij.ide.util.PropertiesComponent
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ApplicationNamesInfo
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.editor.colors.EditorColorsListener
import com.intellij.openapi.editor.colors.EditorColorsManager
import com.intellij.openapi.fileChooser.FileChooserFactory
import com.intellij.openapi.fileChooser.FileSaverDescriptor
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.ui.components.JBLabel
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefJSQuery
import com.intellij.util.ui.JBUI
import com.intellij.util.concurrency.AppExecutorUtil
import com.intellij.util.ui.UIUtil
import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.callback.CefBeforeDownloadCallback
import org.cef.callback.CefDownloadItem
import org.cef.handler.CefDownloadHandlerAdapter
import org.cef.handler.CefFocusHandlerAdapter
import org.cef.handler.CefLifeSpanHandlerAdapter
import org.cef.handler.CefLoadHandler
import org.cef.handler.CefLoadHandlerAdapter
import org.cef.handler.CefRequestHandlerAdapter
import org.cef.network.CefRequest
import java.awt.BorderLayout
import java.awt.FlowLayout
import java.awt.GridBagLayout
import java.awt.event.ComponentAdapter
import java.awt.event.ComponentEvent
import java.awt.event.HierarchyEvent
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.swing.BoxLayout
import javax.swing.JButton
import javax.swing.JComponent
import javax.swing.JPanel
import javax.swing.JProgressBar
import javax.swing.SwingConstants
import javax.swing.Timer

/**
 * One Filament page in the IDE: the running server's GUI in JCEF where a server answers, else a panel that says why and
 * offers to start it. The tool window and each editor tab hold one. `route` is the page's address under the server, as
 * `/ui/harness.html#/new/<folder>`.
 */
class FilamentView(private val project: Project, private var route: String, parent: Disposable) : Disposable {
    val component: JComponent = JPanel(BorderLayout())
    private var browser: JBCefBrowser? = null
    private var origin: URI? = null
    /** The server the page is shown from, as last found. */
    @Volatile private var server: FilamentServer.Running? = null
    /** This page has asked the server for a pairing code since it last connected: a refused one asks no more. */
    @Volatile private var pairAsked = false
    @Volatile private var disposed = false

    init {
        Disposer.register(parent, this)
        views.add(this)
        // The IDE's look followed as its theme, its fonts or its editor's scheme change (FilamentHost.look).
        ApplicationManager.getApplication().messageBus.connect(this).apply {
            subscribe(LafManagerListener.TOPIC, LafManagerListener { browser?.let(FilamentHost::sendLook) })
            subscribe(EditorColorsManager.TOPIC, EditorColorsListener { browser?.let(FilamentHost::sendLook) })
        }
        connect()
    }

    /**
     * Whether Filament's page has loaded here, its bridge given: what the IDE tells it reaches it. False from the moment
     * the browser is sent elsewhere, before its load starts.
     */
    @Volatile private var ready = false
    /** Words for the message box sent before the page had loaded (`compose`), each with when: they go as it loads. */
    private val waiting = CopyOnWriteArrayList<Pair<Long, String>>()

    /**
     * Words for the page's message box (the editor's Ask Filament, Fix with Filament): now, or as the page loads — within
     * WAIT_MINUTES (Filament's first start can take two), past which they are about what the person looked at then.
     */
    fun compose(text: String) {
        val b = browser
        if (ready && b != null) FilamentHost.sendCompose(b, text) else waiting.add(System.nanoTime() to text)
    }

    /** Whether the page is shown, not a panel that says why it is not (`show`). */
    @Volatile private var onPage = false
    /** The server listening.json named when this view last went after it (`follow`): each one is gone after once. */
    @Volatile private var followed: FilamentServer.Listening? = null

    /** `follow`, every few seconds while the page is open. */
    private val following = AppExecutorUtil.getAppScheduledExecutorService().scheduleWithFixedDelay({ follow() }, FOLLOW_SECONDS, FOLLOW_SECONDS, TimeUnit.SECONDS)

    /**
     * The page goes where Filament now listens: a server at another address than the page's (an update, the development
     * Filament's restart on a port of its own); or, where a panel says it is not running, one that started since — at
     * the same address too, another process. A restart at the page's address while the page shows, it rides out itself.
     * Each server once, so a listening.json a stopped server left behind is not asked again and again.
     */
    private fun follow() {
        if (disposed) return
        val now = FilamentServer.listening() ?: return
        val was = server
        val moved = now.url != was?.url
        val started = !onPage && now != was?.listening
        // Another process at the page's own address — the desktop app's, which took the plugin's Filament over —, ridden
        // out by the page itself: its press looked at again (FilamentAllow).
        if (onPage && !moved && now != was?.listening) FilamentAllow.followed(now)
        if (!(moved || started) || now == followed) return
        followed = now
        ApplicationManager.getApplication().invokeLater({ if (!disposed) connect() }, ModalityState.any())
    }

    /** What this page hears of its latest bring-up (`connect`): one it asked for before goes unheard. */
    @Volatile private var hears: ((FilamentSetup.Step) -> Unit)? = null

    /**
     * Brings Filament up (FilamentSetup: found, started or installed, its version one the page works with), the panel
     * saying each step, then shows its page.
     */
    fun connect() {
        if (!JBCefApp.isSupported()) {
            show(status("This IDE runs without its embedded browser (JCEF), which Filament's page needs."))
            return
        }
        show(status("Looking for Filament…"))
        lateinit var hear: (FilamentSetup.Step) -> Unit
        // Its end heard, the bring-up says nothing more to this page: no step of it shows over the page.
        val ended = AtomicBoolean(false)
        hear = { step ->
            if (!disposed && hears === hear && (step !is FilamentSetup.Step.Doing || !ended.get())) {
                if (step !is FilamentSetup.Step.Doing) ended.set(true)
                when (step) {
                    // A thread of its own: the page's own requests never hold the bring-up, nor another page.
                    is FilamentSetup.Step.Up -> ApplicationManager.getApplication().executeOnPooledThread { if (!disposed && hears === hear) open(step.running) }
                    else -> ApplicationManager.getApplication().invokeLater({ if (!disposed && hears === hear) shown(step) }, ModalityState.any())
                }
            }
        }
        hears = hear
        FilamentSetup.bringUp(hear)
    }

    /** A bring-up's step that is no page, said in the panel. */
    private fun shown(step: FilamentSetup.Step) {
        val ide = ApplicationNamesInfo.getInstance().productName
        val again = JButton("Try again").apply { addActionListener { connect() } }
        when (step) {
            is FilamentSetup.Step.Doing -> {
                val panel = setup?.takeIf { it.component.parent === component } ?: SetupPanel().also { setup = it; show(it.component) }
                panel.say(step)
            }
            is FilamentSetup.Step.Failed -> show(status(step.words, again))
            is FilamentSetup.Step.Old -> {
                val v = step.running.version
                if (step.app) show(status(
                    "This Filament app is $v, and Filament's page in $ide needs ${FilamentSetup.NEEDS} or newer. Update the app " +
                        "(Settings › About › Updates › Check now): the page opens here once it has.",
                    JPanel(FlowLayout(FlowLayout.CENTER, JBUI.scale(8), 0)).apply {
                        isOpaque = false
                        add(JButton("Open the Filament app").apply { addActionListener { FilamentServer.openApp() } })
                        add(again)
                    },
                ))
                else show(status("This Filament is $v, and its page in $ide needs ${FilamentSetup.NEEDS} or newer: update it (filament update), then try again.", again))
            }
            is FilamentSetup.Step.Up -> {}
        }
    }

    /** The panel while Filament is brought up, where it shows (`shown`); on the UI thread. */
    private var setup: SetupPanel? = null

    /**
     * The panel while Filament is brought up (FilamentSetup's Doing steps): its words and what the work says now (an
     * installer's latest line) change in place step by step, so the question of usage statistics under them — asked
     * while Filament installs for the first time, answered here ahead of Filament (FilamentConsent) — keeps the person's
     * click and its answer.
     */
    private inner class SetupPanel {
        private val words = wordsLabel("")
        private val detail = JBLabel("", SwingConstants.CENTER).apply {
            alignmentX = JComponent.CENTER_ALIGNMENT
            foreground = UIUtil.getContextHelpForeground()
            font = JBUI.Fonts.smallFont()
            border = JBUI.Borders.empty(6, 16, 0, 16)
            isVisible = false
            // An installer's words as they came, never read as HTML.
            putClientProperty("html.disable", true)
        }
        val component: JComponent = status(words, JPanel().apply {
            layout = BoxLayout(this, BoxLayout.Y_AXIS)
            isOpaque = false
            add(JProgressBar().apply { isIndeterminate = true; alignmentX = JComponent.CENTER_ALIGNMENT })
            add(detail)
            if (FilamentConsent.waits()) add(consentBox())
        })

        fun say(step: FilamentSetup.Step.Doing) {
            words.text = html(step.words)
            detail.text = step.detail?.take(100).orEmpty()
            detail.isVisible = step.detail != null
        }
    }

    /** The question of usage statistics, as the IDE's notification asks it, answered in place. */
    private fun consentBox(): JComponent = JPanel().apply {
        layout = BoxLayout(this, BoxLayout.Y_AXIS)
        isOpaque = false
        alignmentX = JComponent.CENTER_ALIGNMENT
        border = JBUI.Borders.emptyTop(20)
        val words = JBLabel(
            "<html><div style='text-align:center'>Send anonymous usage statistics to filamentdev.com? Its version, your " +
                "system and counts of what ran: never your code, your chats, your keys or file names. Nothing is sent " +
                "until you say yes.</div></html>",
            SwingConstants.CENTER,
        ).apply {
            alignmentX = JComponent.CENTER_ALIGNMENT
            foreground = UIUtil.getContextHelpForeground()
            border = JBUI.Borders.empty(0, 16, 8, 16)
        }
        val buttons = JPanel(FlowLayout(FlowLayout.CENTER, JBUI.scale(8), 0)).apply { isOpaque = false }
        val said = { yes: Boolean ->
            FilamentConsent.answerAhead(yes)
            removeAll()
            add(JBLabel(if (yes) "Thanks. Filament's Settings › Data and privacy changes it any time." else "Nothing is sent. Filament's Settings › Data and privacy changes it any time.", SwingConstants.CENTER).apply {
                alignmentX = JComponent.CENTER_ALIGNMENT
                foreground = UIUtil.getContextHelpForeground()
            })
            revalidate()
            repaint()
        }
        buttons.add(JButton("Send").apply { addActionListener { said(true) } })
        buttons.add(JButton("Don't send").apply { addActionListener { said(false) } })
        buttons.add(JButton("What's sent").apply { addActionListener { BrowserUtil.browse("https://filamentdev.com/telemetry") } })
        add(words)
        add(buttons)
    }

    /**
     * Readies the server found for this page — the name its page loads at, the IDE's folder a project — and shows the
     * page; or says the server is not running. Off the UI thread.
     */
    private fun open(running: FilamentServer.Running?) {
        val base = running?.let { r ->
            FilamentHost.folderOf(project)?.let { FilamentServer.ensureProject(r, it) }
            FilamentServer.pageBase(r)
        }
        ApplicationManager.getApplication().invokeLater({
            if (disposed) return@invokeLater
            stopWaiting()
            server = running
            running?.let { followed = it.listening }
            pairAsked = false
            if (base == null) notRunning() else load(base + FilamentHost.address(project, route))
        }, ModalityState.any())
    }

    /** Opens `url` in this view's browser, made afresh where the rendering mode changed or none was made yet. */
    private fun load(url: String) {
        origin = URI.create(url).let { URI(it.scheme, null, it.host, it.port, null, null, null) }
        ready = false
        val made = browser
        if (made != null && made.isOffScreenRendering == offScreen()) {
            made.loadURL(url)
            show(made.component)
            return
        }
        made?.let { Disposer.dispose(it) }
        val b = JBCefBrowser.createBuilder().setOffScreenRendering(offScreen()).setUrl(url).build()
        Disposer.register(this, b)
        browser = b
        // Made before the browser is: JCEF takes a page's query only then.
        val query = FilamentHost.bridge(project, b) { server }
        handle(b, query)
        paintWhole(b)
        show(b.component)
    }

    /**
     * Off-screen, the IDE copies into its picture of the page only the parts of each frame that changed: a picture made
     * anew — at a new size, shown again — holds black where nothing changed since, until the mouse moves over it (the
     * owner's of 12-11 in Rider). So once the page's size settles, as it shows and as a page loads, the browser is asked
     * for a whole frame (`invalidate`). Windowed, the browser paints its own window whole.
     */
    private fun paintWhole(b: JBCefBrowser) {
        if (!b.isOffScreenRendering) return
        val whole = Timer(SETTLE_MS) { if (!b.isDisposed) b.cefBrowser.invalidate() }.apply { isRepeats = false }
        Disposer.register(b) { whole.stop() }
        val again = { whole.restart() }
        b.component.addComponentListener(object : ComponentAdapter() {
            override fun componentResized(e: ComponentEvent) = again()
            override fun componentShown(e: ComponentEvent) = again()
        })
        b.component.addHierarchyListener { e ->
            if (e.changeFlags and HierarchyEvent.SHOWING_CHANGED.toLong() != 0L && b.component.isShowing) again()
        }
        b.jbCefClient.addLoadHandler(object : CefLoadHandlerAdapter() {
            override fun onLoadEnd(browser: CefBrowser?, frame: CefFrame?, httpStatusCode: Int) {
                if (frame?.isMain == true) ApplicationManager.getApplication().invokeLater({ again() }, ModalityState.any())
            }
        }, b.cefBrowser)
    }

    /**
     * What the page asks of the browser that a plain browser would do itself — leave, pop up, fail to load —, its
     * pairing where the server lets this IDE pair itself, the bridge to the IDE given to the harness's page, and the
     * IDE's documents saved as the page takes the focus.
     */
    private fun handle(b: JBCefBrowser, query: JBCefJSQuery) {
        val client = b.jbCefClient
        client.addFocusHandler(object : CefFocusHandlerAdapter() {
            override fun onGotFocus(browser: CefBrowser?) = FilamentHost.saveForAgents()
        }, b.cefBrowser)
        client.addRequestHandler(object : CefRequestHandlerAdapter() {
            override fun onBeforeBrowse(browser: CefBrowser?, frame: CefFrame?, request: CefRequest?, userGesture: Boolean, isRedirect: Boolean): Boolean {
                if (frame?.isMain != true) return false
                val url = request?.url ?: return false
                if (!ours(url)) return elsewhere(url)
                return pairs(url)
            }
        }, b.cefBrowser)
        client.addLifeSpanHandler(object : CefLifeSpanHandlerAdapter() {
            override fun onBeforePopup(browser: CefBrowser?, frame: CefFrame?, targetUrl: String?, targetFrameName: String?): Boolean {
                val url = targetUrl ?: return true
                if (ours(url)) ApplicationManager.getApplication().invokeLater { FilamentTabs.open(project, pathOf(url), titleOf(url)) }
                else elsewhere(url)
                return true
            }
        }, b.cefBrowser)
        // What the page downloads (an artifact, a chat's export, a picture) is saved where the person says, in the IDE's
        // own save dialog: an embedded browser has no downloads of its own.
        client.addDownloadHandler(object : CefDownloadHandlerAdapter() {
            override fun onBeforeDownload(browser: CefBrowser?, item: CefDownloadItem?, suggestedName: String?, callback: CefBeforeDownloadCallback?): Boolean {
                val cb = callback ?: return false
                val name = suggestedName?.takeIf { it.isNotBlank() } ?: "download"
                ApplicationManager.getApplication().invokeLater({
                    if (disposed || project.isDisposed) return@invokeLater
                    val downloads = Path.of(System.getProperty("user.home"), "Downloads").takeIf { Files.isDirectory(it) }
                    FileChooserFactory.getInstance()
                        .createSaveFileDialog(FileSaverDescriptor("Save File", "Save what Filament's page downloads"), project)
                        .save(downloads, name)
                        ?.let { cb.Continue(it.file.path, false) }
                }, ModalityState.any())
                return true
            }
        }, b.cefBrowser)
        client.addLoadHandler(object : CefLoadHandlerAdapter() {
            override fun onLoadStart(browser: CefBrowser?, frame: CefFrame?, transitionType: CefRequest.TransitionType?) {
                if (frame?.isMain == true) ready = false
            }

            override fun onLoadError(browser: CefBrowser?, frame: CefFrame?, errorCode: CefLoadHandler.ErrorCode?, errorText: String?, failedUrl: String?) {
                if (frame?.isMain != true || errorCode == CefLoadHandler.ErrorCode.ERR_ABORTED) return
                failed(errorText ?: errorCode.toString())
            }

            override fun onLoadEnd(browser: CefBrowser?, frame: CefFrame?, httpStatusCode: Int) {
                val url = frame?.url ?: return
                if (!frame.isMain || !ours(url) || runCatching { URI.create(url).path }.getOrNull() != "/ui/harness.html") return
                frame.executeJavaScript(FilamentHost.bridgeScript(query), url, 0)
                ApplicationManager.getApplication().invokeLater {
                    // A browser this view replaced meanwhile (the rendering mode changed) is no longer the page.
                    if (disposed || this@FilamentView.browser !== b) return@invokeLater
                    FilamentHost.sendLook(b)
                    ready = true
                    val since = System.nanoTime() - TimeUnit.MINUTES.toNanos(WAIT_MINUTES)
                    while (waiting.isNotEmpty()) waiting.removeAt(0).let { (at, text) -> if (at - since > 0) FilamentHost.sendCompose(b, text) }
                }
                // The IDE's tools for the project's chats, once the page is signed in: its sign-in presses for them — the
                // desktop app asked to let it, where it holds its key and the sign-in presses nothing (FilamentAllow).
                val r = server ?: return
                ApplicationManager.getApplication().executeOnPooledThread {
                    FilamentAllow.check(r)
                    FilamentIdeTools.sync(project, r)
                }
            }
        }, b.cefBrowser)
    }

    /**
     * The page went to pair (src/ui/lib/standing.js: the server does not know this browser): this IDE asks the server for
     * a one-time code as `filament open` does, and the page claims it at the server's own name, then goes back to where
     * it was opened. Where the server makes no code — the desktop app holds its key —, the app is asked (FilamentAllow),
     * and its Allow hands the code; the page asks for one typed in where the person would rather. True where the page
     * waits for the code.
     */
    private fun pairs(url: String): Boolean {
        val u = runCatching { URI.create(url) }.getOrNull() ?: return false
        if (u.path != "/ui/pair.html" || (u.rawFragment ?: "").contains("code=") || pairAsked) return false
        val running = server ?: return false
        pairAsked = true
        // The device paired is named for the IDE (src/ui/pair.js `givenName`), which the person may change there.
        val device = "device=" + FilamentHost.encode(ApplicationNamesInfo.getInstance().fullProductName)
        /** The pairing page asking for a code typed in: where no code comes, or the person would rather. */
        val typed: () -> Unit = { browser?.loadURL(url + (if (u.rawFragment.isNullOrEmpty()) "#" else "&") + device) }
        ApplicationManager.getApplication().executeOnPooledThread {
            val p = FilamentServer.pairHere(running)
            val held = p == null && FilamentServer.standing(running)?.held == true
            ApplicationManager.getApplication().invokeLater({
                if (disposed) return@invokeLater
                when {
                    p != null -> claim(running, p, device)
                    held -> waitForApp(running, device, typed)
                    else -> typed()
                }
            }, ModalityState.any())
        }
        return true
    }

    /** The page claims `p` at the server's own name, then goes back to where it was opened. */
    private fun claim(running: FilamentServer.Running, p: FilamentServer.Pairing, device: String) {
        val b = browser ?: return
        val port = URI.create(running.url).port
        val label = p.pageHost.removeSuffix(".localhost")
        val back = FilamentHost.address(project, route)
        origin = URI("http", null, p.pageHost, port, null, null, null)
        b.loadURL("http://${p.pageHost}:$port/ui/pair.html#code=${FilamentHost.encode(p.code)}&name=$label&to=${FilamentHost.encode(back)}&$device")
        show(b.component)
    }

    /** The answer this page waits on from the desktop app (FilamentAllow), let go as the page goes or loads again. */
    @Volatile private var waitsOn: ((FilamentAllow.Result) -> Unit)? = null

    /** Stops waiting on the desktop app's answer (`waitForApp`): the page went elsewhere, or the person would rather type. */
    private fun stopWaiting() {
        waitsOn?.let(FilamentAllow::forget)
        waitsOn = null
    }

    /**
     * The desktop app holds its key: it is asked to let this IDE in, and the page shows the number the person presses on
     * the app's card until it answers — its Allow hands the code the page claims; another page that claimed one first
     * has this one load again, signed in. A code that comes once the page went is handed to the next (FilamentAllow).
     */
    private fun waitForApp(running: FilamentServer.Running, device: String, typed: () -> Unit) {
        val ide = ApplicationNamesInfo.getInstance().productName
        val instead: () -> Unit = {
            stopWaiting()
            typed()
            browser?.let { show(it.component) }
        }
        fun buttons(vararg more: JButton) = JPanel(FlowLayout(FlowLayout.CENTER, JBUI.scale(8), 0)).apply {
            isOpaque = false
            more.forEach { add(it) }
            add(JButton("Type a code instead").apply { addActionListener { instead() } })
        }
        val again = { JButton("Ask again").apply { addActionListener { connect() } } }
        val opener = { JButton("Open the Filament app").apply { addActionListener { FilamentServer.openApp() } } }
        fun asking(match: Int?) = show(status(
            if (match == null) "Filament runs in its desktop app. Asking it to let $ide in…"
            else "Filament runs in its desktop app. To sign $ide in, press <b>$match</b> on the card the app shows.",
            if (FilamentServer.appOpener() != null) buttons(opener()) else buttons(),
        ))
        asking(null)
        lateinit var heard: (FilamentAllow.Result) -> Unit
        heard = { result ->
            ApplicationManager.getApplication().invokeLater({
                if (disposed || waitsOn !== heard) {
                    // Off the UI thread: an ask under way holds FilamentAllow while the app is asked.
                    if (result is FilamentAllow.Result.Code) ApplicationManager.getApplication().executeOnPooledThread { FilamentAllow.handOn(running.url, result) }
                    return@invokeLater
                }
                if (result !is FilamentAllow.Result.Showing) waitsOn = null
                when (result) {
                    is FilamentAllow.Result.Showing -> asking(result.match)
                    is FilamentAllow.Result.Code -> claim(running, result.pairing, device)
                    FilamentAllow.Result.Allowed -> connect()
                    FilamentAllow.Result.Declined -> show(status("The Filament app said Not now.", buttons(again())))
                    is FilamentAllow.Result.Wrong -> show(status("The number pressed in the Filament app wasn't ${result.match}, so $ide wasn't let in.", buttons(again())))
                    FilamentAllow.Result.Gone -> show(status("The Filament app didn't answer.", buttons(again())))
                }
            }, ModalityState.any())
        }
        waitsOn = heard
        ApplicationManager.getApplication().executeOnPooledThread { FilamentAllow.ask(running, heard) }
    }

    /**
     * Whether `url` is the server's own page: its port on this computer, at 127.0.0.1, localhost or a name under
     * localhost (a browser here is paired at filament-<hex>.localhost, an artifact at <name>.art.localhost).
     */
    private fun ours(url: String): Boolean {
        val o = origin ?: return false
        val u = runCatching { URI.create(url) }.getOrNull() ?: return false
        if (u.scheme == "about" || u.scheme == "data" || u.scheme == "blob" || u.scheme == "devtools") return true
        val host = u.host?.lowercase() ?: return false
        val local = host == "127.0.0.1" || host == "localhost" || host.endsWith(".localhost") || host == "[::1]"
        return u.scheme == o.scheme && local && u.port == o.port
    }

    /**
     * A link out of Filament's page: a jetbrains:// file link opens the file in this IDE (src/ui/harness/lib/editors.js
     * makes them), anything else goes to the system's browser or the program its scheme names. Always true: handled.
     */
    private fun elsewhere(url: String): Boolean {
        if (url.startsWith("jetbrains://")) {
            val path = queryOf(url)["path"]
            if (!path.isNullOrBlank()) {
                ApplicationManager.getApplication().invokeLater {
                    val file = LocalFileSystem.getInstance().refreshAndFindFileByPath(path.replace('\\', '/'))
                    if (file != null && !project.isDisposed) OpenFileDescriptor(project, file).navigate(true)
                }
                return true
            }
        }
        BrowserUtil.browse(url)
        return true
    }

    /** The page did not load: the server went away, or answered with nothing at that address. Never retried by itself. */
    private fun failed(why: String) {
        ApplicationManager.getApplication().executeOnPooledThread {
            val running = FilamentServer.find()
            ApplicationManager.getApplication().invokeLater({
                if (disposed) return@invokeLater
                if (running == null) notRunning()
                else show(status("Filament's page did not load ($why).", JButton("Try again").apply { addActionListener { connect() } }))
            }, ModalityState.any())
        }
    }

    /**
     * Filament went while its page showed — the app quit, maybe on purpose —: started again on the person's word alone
     * (`connect`), as one that starts by itself meanwhile is followed (`follow`).
     */
    private fun notRunning() {
        show(status("Filament isn't running on this computer.", JButton("Start Filament").apply { addActionListener { connect() } }))
    }

    /** Moves this page to `route`, an address under the server. */
    fun go(route: String) {
        this.route = route
        val o = origin
        val b = browser
        if (o == null || b == null) return connect()
        ready = false
        b.loadURL(o.toString() + FilamentHost.address(project, route))
    }

    /** The address under the server this page shows now, as `/ui/harness.html#/task/<id>`. */
    fun current(): String {
        val url = browser?.cefBrowser?.url ?: return route
        return if (ours(url)) pathOf(url) else route
    }

    fun reload() {
        val b = browser ?: return connect()
        ready = false
        b.cefBrowser.reloadIgnoreCache()
    }

    private fun show(c: JComponent) {
        onPage = c === browser?.component
        component.removeAll()
        component.add(c, BorderLayout.CENTER)
        component.revalidate()
        component.repaint()
    }

    private fun status(words: String, below: JComponent? = null): JComponent = status(wordsLabel(words), below)

    private fun status(words: JBLabel, below: JComponent?): JComponent {
        val column = JPanel().apply {
            layout = BoxLayout(this, BoxLayout.Y_AXIS)
            isOpaque = false
            add(words)
            below?.let { it.alignmentX = JComponent.CENTER_ALIGNMENT; add(it) }
        }
        return JPanel(GridBagLayout()).apply { add(column) }
    }

    private fun wordsLabel(words: String) = JBLabel(html(words), SwingConstants.CENTER).apply {
        alignmentX = JComponent.CENTER_ALIGNMENT
        foreground = UIUtil.getContextHelpForeground()
        border = JBUI.Borders.empty(0, 16, 12, 16)
    }

    private fun html(words: String) = "<html><div style='text-align:center'>$words</div></html>"

    override fun dispose() {
        disposed = true
        stopWaiting()
        following.cancel(false)
        views.remove(this)
        browser = null
    }

    companion object {
        private const val OFF_SCREEN_KEY = "filament.jcef.offScreen"
        /**
         * How long after the page's last change of size, or its show, the whole frame is asked for (`paintWhole`): past
         * the IDE's own wait before it hands the browser the new size (JBCefOsrComponent, `ide.browser.jcef.resize_delay_ms`)
         * and the browser's first frame at it.
         */
        private val SETTLE_MS = Integer.getInteger("ide.browser.jcef.resize_delay_ms", 100) + 250
        /** How often a page looks at where Filament listens (`follow`): a file read, nothing more. */
        private const val FOLLOW_SECONDS = 3L
        /** How long words for the message box wait for the page to load (`compose`). */
        private const val WAIT_MINUTES = 5L
        private val views = CopyOnWriteArrayList<FilamentView>()

        /** Whether pages draw off-screen (JetBrains' default) or into a window of their own; windowed unless set. */
        fun offScreen(): Boolean = PropertiesComponent.getInstance().getBoolean(OFF_SCREEN_KEY, false)

        /** Sets the rendering mode and opens every Filament page again in it. */
        fun setOffScreen(on: Boolean) {
            PropertiesComponent.getInstance().setValue(OFF_SCREEN_KEY, on, false)
            views.forEach { it.connect() }
        }

        /** Shows the development Filament, or the installed one, in every Filament page. */
        fun setDevelopment(on: Boolean) {
            FilamentServer.development = on
            views.forEach { it.connect() }
        }

        private fun queryOf(url: String): Map<String, String> {
            val q = url.substringAfter('?', "").substringBefore('#')
            return q.split('&').filter { it.contains('=') }.associate {
                URLDecoder.decode(it.substringBefore('='), StandardCharsets.UTF_8) to URLDecoder.decode(it.substringAfter('='), StandardCharsets.UTF_8)
            }
        }

        /** The address under the server, its path, query and fragment. */
        private fun pathOf(url: String): String {
            val u = URI.create(url)
            return (u.rawPath ?: "/") + (u.rawQuery?.let { "?$it" } ?: "") + (u.rawFragment?.let { "#$it" } ?: "")
        }

        private fun titleOf(url: String): String = if (url.contains("console")) "Filament console" else "Filament"
    }
}
