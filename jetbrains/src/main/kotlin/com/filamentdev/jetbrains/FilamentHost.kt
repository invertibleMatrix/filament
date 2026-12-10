package com.filamentdev.jetbrains

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.history.LocalHistory
import com.intellij.ide.GeneralSettings
import com.intellij.ide.SaveAndSyncHandler
import com.intellij.ide.plugins.PluginManagerCore
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ApplicationNamesInfo
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.editor.colors.EditorColorsManager
import com.intellij.openapi.extensions.PluginId
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.io.FileUtil
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.ui.JBColor
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import java.awt.Color
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.atomic.AtomicBoolean
import javax.swing.UIManager

/**
 * The IDE as the host of Filament's page (src/ui/harness/lib/host-profile.js): the page's address names this IDE, the
 * project its window holds and what the IDE does in the page's place, and `window.filamentHost.call(op, args)` asks the
 * IDE for it, answered once the IDE has done it. The page leaves to the IDE only what the address says the IDE provides.
 */
object FilamentHost {
    private val LOG = logger<FilamentHost>()
    private val GSON = Gson()
    private val TERMINAL = PluginId.getId("org.jetbrains.plugins.terminal")

    /** Whether this IDE has its Terminal (a plugin some IDEs leave out or the person turns off). */
    fun terminalHere(): Boolean = PluginManagerCore.isPluginInstalled(TERMINAL) && !PluginManagerCore.isDisabled(TERMINAL)

    /**
     * What the IDE does in the page's place, in the profile's words (host-profile.js `PROVIDES`): its editor opens files
     * and shows diffs, and its Terminal opens a shell where it has one.
     */
    fun provides(): String = buildList {
        add("files")
        add("diff")
        if (terminalHere()) add("terminal")
    }.joinToString(",")

    /** The project's folder as this computer writes it (`H:\work\app` on Windows), or null for a project with none. */
    fun folderOf(project: Project): String? = project.basePath?.let { FileUtil.toSystemDependentName(it) }

    /** The words of the address that are the host's profile (host-profile.js `hostProfileOf`): the IDE's to write alone. */
    private val PROFILE = setOf("host", "name", "project", "provides", "look")

    /**
     * `route` with this IDE's profile in its query, its look among it (`look`): the harness's page alone. Whatever profile
     * the route carries is dropped first — a page or a link in a chat's words (a popup's address) may name any folder —,
     * the rest of its query and its fragment kept. On the IDE's thread: the look reads its theme.
     */
    fun address(project: Project, route: String): String {
        val path = route.substringBefore('#')
        val page = path.substringBefore('?')
        if (page != "/ui/harness.html") return route
        val fragment = route.substring(path.length)
        val kept = path.substringAfter('?', "").split('&').filter { part ->
            val key = runCatching { URLDecoder.decode(part.substringBefore('='), StandardCharsets.UTF_8) }.getOrNull()
            part.isNotEmpty() && key != null && key !in PROFILE
        }
        val profile = buildList {
            add("host" to "jetbrains")
            add("name" to ApplicationNamesInfo.getInstance().fullProductName)
            folderOf(project)?.let { add("project" to it) }
            add("provides" to provides())
            add("look" to look().toString())
        }.map { (k, v) -> "$k=${encode(v)}" }
        return page + "?" + (kept + profile).joinToString("&") + fragment
    }

    /**
     * The IDE's look as the page wears it (src/ui/harness/lib/host-look.js): dark or light, its colours by the names
     * there, from the IDE's theme and its editor's scheme, its UI font and its editor's font. A colour the theme does not
     * name is left out, and the page keeps Filament's.
     */
    fun look(): JsonObject {
        val scheme = EditorColorsManager.getInstance().globalScheme
        fun ui(vararg keys: String): Color? = keys.firstNotNullOfOrNull { UIManager.getColor(it) }
        val colors = JsonObject()
        listOf(
            "background" to ui("Panel.background"),
            "panel" to scheme.defaultBackground,
            "input" to ui("TextField.background"),
            "text" to ui("Label.foreground"),
            "muted" to ui("Component.infoForeground", "Label.disabledForeground"),
            "line" to ui("Component.borderColor", "Borders.color"),
            "accent" to ui("Component.focusColor", "Link.activeForeground"),
            "selection" to ui("List.selectionBackground"),
            "error" to ui("Component.errorFocusColor"),
            "warning" to ui("Component.warningFocusColor"),
        ).forEach { (name, c) -> if (c != null) colors.addProperty(name, "#%02x%02x%02x".format(c.red, c.green, c.blue)) }
        return JsonObject().apply {
            addProperty("dark", !JBColor.isBright())
            add("colors", colors)
            UIManager.getFont("Label.font")?.let { f -> add("font", JsonObject().apply { addProperty("family", f.family); addProperty("size", f.size) }) }
            add("code", JsonObject().apply { addProperty("family", scheme.editorFontName); addProperty("size", scheme.editorFontSize) })
        }
    }

    /**
     * The IDE's look sent to a page of Filament's (`look`), as its theme, its fonts or its editor's scheme change and as
     * a page loads — whose address may carry the look of when it was first opened: the page wears it at once.
     */
    fun sendLook(browser: JBCefBrowserBase) = tell(browser, JsonObject().apply { add("look", look()) })

    /** Words for the page's message box, below what it holds, nothing sent (src/ui/harness/lib/host-profile.js `composedIn`). */
    fun sendCompose(browser: JBCefBrowserBase, text: String) = tell(browser, JsonObject().apply { addProperty("compose", text) })

    /** What the IDE tells the page: a `filamenthost` event on its window, `detail` as given. */
    private fun tell(browser: JBCefBrowserBase, detail: JsonObject) {
        val b = browser.cefBrowser
        b.executeJavaScript("window.dispatchEvent(new CustomEvent('filamenthost', { detail: $detail }));", b.url, 0)
    }

    /** A value as an address carries it: a space is `%20`, never `+`, which some readers keep as it is. */
    fun encode(s: String): String = URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20")

    /**
     * One call's answer, given once the IDE has done its work: the page's promise for call `id` settled through
     * `window.filamentHostSettle` (`bridgeScript`). Given once; a page gone meanwhile hears nothing.
     */
    class Answer(private val browser: JBCefBrowserBase, private val id: Long) {
        private val given = AtomicBoolean(false)

        fun done(value: Boolean) = settle(true, GSON.toJson(value))

        fun refuse(words: String) = settle(false, GSON.toJson(words))

        private fun settle(ok: Boolean, json: String) {
            if (!given.compareAndSet(false, true)) return
            val b = browser.cefBrowser
            b.executeJavaScript("window.filamentHostSettle && window.filamentHostSettle($id, $ok, $json);", b.url, 0)
        }
    }

    /**
     * The bridge's query, made with the browser before it loads anything (JCEF takes a query only then), and what each
     * call does. Each answers at once that it was heard and later, through its `Answer`, how it went — so a call that
     * waits on the IDE's own thread (a save, a diff opened) never holds the browser's:
     * - `openFile` {path, line}: a whole path in this IDE's editor, at a 1-based line; false where there is no such file.
     * - `showDiff` {cwd, title, files, at}: a place's files in the IDE's diff viewer (FilamentDiff).
     * - `openTerminal` {cwd, name}: a shell in the IDE's Terminal in that folder; false where it has no Terminal.
     * - `refresh` {}: the IDE takes in what changed on disk, as it does when its window comes to the front.
     * - `label` {text}: a Local History label, a point the person can take the project's files back to.
     * Any other is refused.
     */
    fun bridge(project: Project, browser: JBCefBrowserBase, server: () -> FilamentServer.Running?): JBCefJSQuery {
        val query = JBCefJSQuery.create(browser)
        Disposer.register(browser, query)
        query.addHandler { request ->
            val call = runCatching { JsonParser.parseString(request).asJsonObject }.getOrNull()
            val id = call?.get("id")?.takeIf { it.isJsonPrimitive }?.asLong
            if (call == null || id == null) {
                LOG.info("Filament's page asked the IDE something it could not read")
                return@addHandler JBCefJSQuery.Response(null, 400, "The IDE could not read the call")
            }
            val args = call.get("args")?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
            val answer = Answer(browser, id)
            try {
                when (call.get("op")?.takeIf { it.isJsonPrimitive }?.asString) {
                    "openFile" -> answer.done(openFile(project, args))
                    "showDiff" -> FilamentDiff.show(project, server(), args, answer)
                    "openTerminal" -> openTerminal(project, args, answer)
                    "refresh" -> {
                        SaveAndSyncHandler.getInstance().scheduleRefresh()
                        answer.done(true)
                    }
                    "label" -> label(project, args, answer)
                    "attention" -> {
                        FilamentToolWindowFactory.attention(project, args.get("needs")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0)
                        answer.done(true)
                    }
                    else -> answer.refuse("This IDE does not do that")
                }
            } catch (e: Exception) {
                LOG.info("The IDE could not do what Filament's page asked: ${e.message}")
                answer.refuse("The IDE could not do that")
            }
            JBCefJSQuery.Response("")
        }
        return query
    }

    /**
     * The script that gives the page `window.filamentHost`, run in the harness's page once it has loaded: each call a
     * promise the IDE settles by its number (`Answer`), or refuses at once where it could not read it.
     */
    fun bridgeScript(query: JBCefJSQuery): String {
        val ask = query.inject(
            "JSON.stringify({ id: id, op: String(op), args: args || {} })",
            "function () {}",
            "function (code, words) { settle(id, false, words); }",
        )
        return """
            (function () {
              if (window.filamentHost) return;
              var waiting = new Map();
              var next = 1;
              function settle(id, ok, value) {
                var w = waiting.get(id);
                if (!w) return;
                waiting.delete(id);
                if (ok) w.resolve(value); else w.reject(new Error(String(value || "The IDE could not do that")));
              }
              Object.defineProperty(window, "filamentHostSettle", { value: settle });
              window.filamentHost = Object.freeze({ version: 2, call: function (op, args) {
                return new Promise(function (resolve, reject) {
                  var id = next++;
                  waiting.set(id, { resolve: resolve, reject: reject });
                  $ask
                });
              } });
            })();
        """.trimIndent()
    }

    /**
     * The IDE's unsaved documents written to disk as Filament's page takes the focus, where the person keeps the IDE's
     * own rule for it (Settings › System Settings: save files when switching to a different application or a built-in
     * terminal): an agent reads files from disk alone, as a terminal's program does.
     */
    fun saveForAgents() {
        if (!GeneralSettings.getInstance().isSaveOnFrameDeactivation) return
        ApplicationManager.getApplication().invokeLater({ FileDocumentManager.getInstance().saveAllDocuments() }, ModalityState.nonModal())
    }

    /** A string argument, trimmed, or null where there is none. */
    fun JsonObject.text(name: String): String? = get(name)?.takeIf { it.isJsonPrimitive }?.asString?.trim()?.takeIf { it.isNotEmpty() }

    /** A whole path the page names, as this computer writes it, or null where it names none or a relative one. */
    fun wholePath(s: String?): Path? = s?.let { runCatching { Path.of(FileUtil.toSystemDependentName(it)) }.getOrNull() }?.takeIf { it.isAbsolute }

    /** Opens a file the page names in this IDE's editor; false where there is no such file. */
    private fun openFile(project: Project, args: JsonObject): Boolean {
        val whole = wholePath(args.text("path"))?.takeIf { Files.isRegularFile(it) } ?: return false
        val line = (args.get("line")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0).coerceAtLeast(0)
        ApplicationManager.getApplication().invokeLater {
            if (project.isDisposed) return@invokeLater
            val file = LocalFileSystem.getInstance().refreshAndFindFileByNioFile(whole) ?: return@invokeLater
            (if (line > 0) OpenFileDescriptor(project, file, line - 1, 0) else OpenFileDescriptor(project, file)).navigate(true)
        }
        return true
    }

    /** A shell in the IDE's Terminal, in the folder the page names, its tab named as the page says. */
    private fun openTerminal(project: Project, args: JsonObject, answer: Answer) {
        val folder = wholePath(args.text("cwd"))?.takeIf { Files.isDirectory(it) }
        if (folder == null || !terminalHere()) return answer.done(false)
        val name = args.text("name")?.take(40) ?: folder.fileName?.toString() ?: "Filament"
        ApplicationManager.getApplication().invokeLater({
            answer.done(!project.isDisposed && FilamentTerminal.open(project, folder.toString(), name))
        }, ModalityState.nonModal())
    }

    /** A Local History label in this project, named as the page says. */
    private fun label(project: Project, args: JsonObject, answer: Answer) {
        val text = args.text("text")?.take(120) ?: return answer.done(false)
        ApplicationManager.getApplication().invokeLater({
            if (project.isDisposed) return@invokeLater answer.done(false)
            LocalHistory.getInstance().putSystemLabel(project, text)
            answer.done(true)
        }, ModalityState.nonModal())
    }
}
