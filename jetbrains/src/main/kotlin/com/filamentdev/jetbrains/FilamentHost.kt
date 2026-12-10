package com.filamentdev.jetbrains

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ApplicationNamesInfo
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.io.FileUtil
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path

/**
 * The IDE as the host of Filament's page (src/ui/harness/lib/host-profile.js): the page's address names this IDE, the
 * project its window holds and what the IDE does in the page's place, and `window.filamentHost.call(op, args)` asks the
 * IDE for it. The page leaves to the IDE only what the address says the IDE provides.
 */
object FilamentHost {
    private val LOG = logger<FilamentHost>()

    /** What the IDE does in the page's place, in the profile's words (host-profile.js `PROVIDES`): it opens files. */
    private const val PROVIDES = "files"

    /** The project's folder as this computer writes it (`H:\work\app` on Windows), or null for a project with none. */
    fun folderOf(project: Project): String? = project.basePath?.let { FileUtil.toSystemDependentName(it) }

    /**
     * `route` with the host's profile in its query: the harness's page alone, and only where it names none already —
     * a route the page itself moved to keeps the profile it was opened with.
     */
    fun address(project: Project, route: String): String {
        val path = route.substringBefore('#')
        if (!path.startsWith("/ui/harness.html") || Regex("[?&]host=").containsMatchIn(path)) return route
        val fragment = route.substring(path.length)
        val profile = buildList {
            add("host" to "jetbrains")
            add("name" to ApplicationNamesInfo.getInstance().fullProductName)
            folderOf(project)?.let { add("project" to it) }
            add("provides" to PROVIDES)
        }.joinToString("&") { (k, v) -> "$k=${encode(v)}" }
        return path + (if (path.contains('?')) "&" else "?") + profile + fragment
    }

    /** A value as an address carries it: a space is `%20`, never `+`, which some readers keep as it is. */
    fun encode(s: String): String = URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20")

    /**
     * The bridge's query, made with the browser before it loads anything (JCEF takes a query only then), and what each
     * call does: `openFile` opens a whole path in this IDE's editor, at a 1-based line where one is named, and answers
     * whether the file is there; any other call is refused.
     */
    fun bridge(project: Project, browser: JBCefBrowserBase): JBCefJSQuery {
        val query = JBCefJSQuery.create(browser)
        Disposer.register(browser, query)
        query.addHandler { request ->
            try {
                val o = JsonParser.parseString(request).asJsonObject
                val args = o.get("args")?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
                when (o.get("op")?.asString) {
                    "openFile" -> JBCefJSQuery.Response(openFile(project, args).toString())
                    else -> JBCefJSQuery.Response(null, 404, "This IDE does not do that")
                }
            } catch (e: Exception) {
                LOG.info("Filament's page asked the IDE something it could not read: ${e.message}")
                JBCefJSQuery.Response(null, 400, "The IDE could not read the call")
            }
        }
        return query
    }

    /** The script that gives the page `window.filamentHost`, run in the harness's page once it has loaded. */
    fun bridgeScript(query: JBCefJSQuery): String {
        val ask = query.inject(
            "JSON.stringify({ op: String(op), args: args || {} })",
            "function (r) { resolve(r ? JSON.parse(r) : null); }",
            "function (code, words) { reject(new Error(words)); }",
        )
        return "window.filamentHost = Object.freeze({ version: 1, call: function (op, args) { return new Promise(function (resolve, reject) { $ask }); } });"
    }

    /** Opens a file the page names in this IDE's editor; false where there is no such file. */
    private fun openFile(project: Project, args: JsonObject): Boolean {
        val path = args.get("path")?.asString?.trim().orEmpty()
        if (path.isEmpty()) return false
        val whole = runCatching { Path.of(FileUtil.toSystemDependentName(path)) }.getOrNull() ?: return false
        if (!whole.isAbsolute || !Files.isRegularFile(whole)) return false
        val line = (args.get("line")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0).coerceAtLeast(0)
        ApplicationManager.getApplication().invokeLater {
            if (project.isDisposed) return@invokeLater
            val file = LocalFileSystem.getInstance().refreshAndFindFileByNioFile(whole) ?: return@invokeLater
            (if (line > 0) OpenFileDescriptor(project, file, line - 1, 0) else OpenFileDescriptor(project, file)).navigate(true)
        }
        return true
    }
}
