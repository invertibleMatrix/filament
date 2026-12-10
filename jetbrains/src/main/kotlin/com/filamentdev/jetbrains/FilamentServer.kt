package com.filamentdev.jetbrains

import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.ide.util.PropertiesComponent
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.util.SystemInfo
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.util.EnvironmentUtil
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration
import java.util.Base64
import java.util.concurrent.TimeUnit

/**
 * The Filament on this computer: where its data folder is, whether a server listens there, and the installed program
 * that starts one. The plugin shows the one that runs — the desktop app's, a service's, `filament start`'s, or the
 * server build it installed and started itself (FilamentSetup) —, so every IDE window, the app and a browser share
 * its chats and running turns.
 */
object FilamentServer {
    private val LOG = logger<FilamentServer>()

    /** Where listening.json says a server listens: its address and its process, where it names one. */
    data class Listening(val url: String, val pid: Long?)

    /** A server that answers: where listening.json says it listens, and its version. */
    data class Running(val listening: Listening, val version: String) {
        val url get() = listening.url
    }

    /**
     * HTTP/1.1 alone: Java's client otherwise asks to upgrade a plain-http connection to HTTP/2, and Filament's server
     * takes any upgrade for a WebSocket ("404 no such websocket"). Never through the IDE's proxy: the server is this
     * computer's.
     */
    private val http: HttpClient = HttpClient.newBuilder()
        .version(HttpClient.Version.HTTP_1_1)
        .proxy(HttpClient.Builder.NO_PROXY)
        .connectTimeout(Duration.ofSeconds(2))
        .build()

    private const val DEVELOPMENT_KEY = "filament.development"

    /**
     * Whether the plugin shows the development Filament — the one a checkout of Filament runs, on its own data folder
     * (Filament-dev) — rather than the installed one: for working on Filament itself.
     */
    var development: Boolean
        get() = PropertiesComponent.getInstance().getBoolean(DEVELOPMENT_KEY, false)
        set(on) = PropertiesComponent.getInstance().setValue(DEVELOPMENT_KEY, on, false)

    /**
     * Filament's data folder, as src/services/config/paths.js resolves it: FILAMENT_DATA_DIR, else %APPDATA%\Filament on
     * Windows and the XDG config folder's `filament` elsewhere (macOS too) — Filament-dev (`filament-dev`) beside it for
     * the development Filament. `-Dfilament.dataDir` points the plugin at any other.
     */
    fun dataDir(): Path {
        System.getProperty("filament.dataDir")?.takeIf { it.isNotBlank() }?.let { return Path.of(it) }
        System.getenv("FILAMENT_DATA_DIR")?.takeIf { it.isNotBlank() }?.let { return Path.of(it) }
        val home = System.getProperty("user.home")
        val tail = if (development) "-dev" else ""
        if (SystemInfo.isWindows) return Path.of(System.getenv("APPDATA") ?: Path.of(home, "AppData", "Roaming").toString(), "Filament$tail")
        val config = System.getenv("XDG_CONFIG_HOME")?.takeIf { it.isNotBlank() } ?: Path.of(home, ".config").toString()
        return Path.of(config, "filament$tail")
    }

    /**
     * The address Filament's page loads at for this computer's browser: the server's own name under localhost
     * (src/services/machine.js `pageHost`), so the page's sign-in cookie is that name's alone — never 127.0.0.1's, which
     * a browser sends to every port there, the development Filament's and any server an agent runs among them. The
     * listening address where the server names none.
     */
    fun pageBase(running: Running): String {
        val host = call(running, "GET", "/api/remote/pair", null)?.get("pageHost")?.takeIf { it.isJsonPrimitive }?.asString
        if (host == null || !PAGE_HOST.matches(host)) return running.url
        return "http://$host:${URI.create(running.url).port}"
    }

    /**
     * Makes the IDE's folder a Filament project, as Add project does (`POST /api/memory/projects`, the same project for a
     * worktree's folder as for its main folder's): the folder an IDE window holds is one the person opened.
     */
    fun ensureProject(running: Running, folder: String) {
        call(running, "POST", "/api/memory/projects", JsonObject().apply { addProperty("cwd", folder) })
    }

    /** The Filament project of `folder`, by its id, made one where it was not (`ensureProject`); null where none answers. */
    private fun projectId(running: Running, folder: String): String? {
        ensureProject(running, folder)
        val o = call(running, "POST", "/api/memory/projects/of", JsonObject().apply { add("paths", JsonArray().apply { add(folder) }) })
        val p = o?.get("projects")?.takeIf { it.isJsonArray }?.asJsonArray?.firstOrNull()?.takeIf { it.isJsonObject }?.asJsonObject ?: return null
        if (p.get("known")?.takeIf { it.isJsonPrimitive }?.asBoolean != true) return null
        return p.get("id")?.takeIf { it.isJsonPrimitive }?.asString
    }

    /**
     * `folder`'s project's own connector of `name` as Filament lists it (GET /api/mcp-servers): the scope it is kept at,
     * and its spec, null where the project holds none of that name; null where Filament did not answer.
     */
    fun projectConnector(running: Running, folder: String, name: String): Pair<String, JsonObject?>? {
        val scope = "project:" + (projectId(running, folder) ?: return null)
        val list = call(running, "GET", "/api/mcp-servers?scope=${FilamentHost.encode(scope)}", null) ?: return null
        val row = list.get("servers")?.takeIf { it.isJsonArray }?.asJsonArray
            ?.mapNotNull { it.takeIf { e -> e.isJsonObject }?.asJsonObject }
            ?.firstOrNull { it.get("name")?.asString == name && it.get("own")?.asBoolean == true }
        return scope to row?.get("spec")?.takeIf { it.isJsonObject }?.asJsonObject
    }

    /** How a write that may ask for the person's press went (`putConnector`, `deleteConnector`). */
    enum class Write { DONE, NEEDS_PRESS, FAILED }

    /**
     * A connector written at `scope` as `entry` says (PUT /api/mcp-servers/<scope>/<name>): a change of the chats'
     * servers, which they weigh — a press, as it starts a server (`write`).
     */
    fun putConnector(running: Running, scope: String, name: String, entry: JsonObject): Write =
        write(running, "PUT", "/api/mcp-servers/${FilamentHost.encode(scope)}/${FilamentHost.encode(name)}", entry)

    /** A connector of the place at `scope` taken away: a press where that starts one beneath it (`write`). */
    fun deleteConnector(running: Running, scope: String, name: String): Write =
        write(running, "DELETE", "/api/mcp-servers/${FilamentHost.encode(scope)}/${FilamentHost.encode(name)}", null)

    /**
     * A write the person's press may be asked for, sent with the sign-in of the IDE's page (`pageDevice`) beside the owner
     * key: while the desktop app holds its key, the owner key presses nothing — any program running as the person reads
     * it — and a device the person paired with a code from the app does (src/http/guards.js `pressRefusal`), so the
     * plugin presses as its page does, for what the person said yes to in the IDE. NEEDS_PRESS where Filament answered
     * that the press was missing though the page is signed in: its pairing is one made without the app. Without a
     * sign-in, FAILED: the page is still to pair, and the write is tried again as it loads, signed in.
     */
    private fun write(running: Running, method: String, path: String, body: JsonObject?): Write {
        val device = pageDevice(running)
        val a = exchange(running, method, path, body, device = device) ?: return Write.FAILED
        if (a.status == 200) return Write.DONE
        val press = a.body?.get("press")?.takeIf { it.isJsonPrimitive }?.asBoolean == true
        return if (a.status == 403 && press && device != null) Write.NEEDS_PRESS else Write.FAILED
    }

    /** The page's sign-in cookie (src/http/guards.js `DEVICE_COOKIE`), at this computer's own name over plain http. */
    private const val DEVICE_COOKIE = "filament_device"

    /**
     * The device the IDE's page signed in as at the server's own name: its HttpOnly cookie, as JCEF keeps it. Read for each
     * write, never kept, logged or sent anywhere but this server. Null where JCEF has not started (it is not started for
     * this) or the page holds no sign-in there.
     */
    private fun pageDevice(running: Running): String? {
        if (!JBCefApp.isStarted()) return null
        val base = pageBase(running).takeIf { it != running.url } ?: return null
        return try {
            JBCefBrowserBase.getGlobalJBCefCookieManager().getCookies("$base/", true).get(2, TimeUnit.SECONDS)
                .firstOrNull { it.name == DEVICE_COOKIE }?.value?.takeIf { it.isNotBlank() }
        } catch (e: Exception) {
            // None to read: JCEF answers no visit where it keeps no cookie for the address, and the wait runs out.
            null
        }
    }

    /** A one-time code that pairs this computer's browser (`filament open`'s): its code and the name the page pairs at. */
    data class Pairing(val code: String, val pageHost: String)

    /**
     * A code for this IDE's page to claim, as `filament open` asks for one; null where the server makes none — the desktop
     * app holds its key and pairs a browser itself, and the page then asks for a code from it.
     */
    fun pairHere(running: Running): Pairing? {
        val o = call(running, "POST", "/api/remote/pair", JsonObject().apply { addProperty("scope", "full"); addProperty("here", true) }) ?: return null
        val code = o.get("code")?.takeIf { it.isJsonPrimitive }?.asString ?: return null
        val host = o.get("pageHost")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { PAGE_HOST.matches(it) } ?: return null
        return Pairing(code, host)
    }

    /** This Filament's own name under localhost (src/services/machine.js `PAGE_LABEL`). */
    private val PAGE_HOST = Regex("^filament-[0-9a-f]{12}\\.localhost$")

    /**
     * Where this IDE's press stands with the server (GET /api/remote/me, as this computer, with the page's sign-in):
     * whether the desktop app holds its key, whether the page's press goes through, and whether the page is signed in.
     */
    data class Standing(val held: Boolean, val presses: Boolean, val signedIn: Boolean)

    /** Where this IDE's press stands; null where the server did not answer. Blocking. */
    fun standing(running: Running): Standing? {
        val o = exchange(running, "GET", "/api/remote/me", null, device = pageDevice(running))?.takeIf { it.status == 200 }?.body ?: return null
        val bool = { k: String -> o.get(k)?.takeIf { it.isJsonPrimitive }?.asBoolean == true }
        return Standing(bool("held"), bool("presses"), o.get("here")?.isJsonObject == true)
    }

    /**
     * An ask of this IDE's to the desktop app (src/services/ide-asks.js): its id, the secret its answer is taken by, and
     * the number the IDE shows — the one of the app card's the person presses.
     */
    data class Ask(val id: String, val secret: String, val match: Int)

    /** How an ask to the app went: made, needless (the page presses already, or no app holds a key), or failed. */
    sealed interface Asked {
        data class Made(val ask: Ask) : Asked
        object Needless : Asked
        object Failed : Asked
    }

    /**
     * Asks the desktop app to let this IDE's page press (POST /api/remote/ide-asks), for its sign-in where it has one, or
     * for a pairing that presses where it is still to pair. Blocking.
     */
    fun askApp(running: Running, name: String): Asked {
        val a = exchange(running, "POST", "/api/remote/ide-asks", JsonObject().apply { addProperty("name", name) }, device = pageDevice(running)) ?: return Asked.Failed
        if (a.status == 409) return Asked.Needless
        val o = a.body?.takeIf { a.status == 200 } ?: return Asked.Failed
        if (o.get("state")?.asString == "allowed") return Asked.Needless
        val id = o.get("id")?.takeIf { it.isJsonPrimitive }?.asString ?: return Asked.Failed
        val secret = o.get("secret")?.takeIf { it.isJsonPrimitive }?.asString ?: return Asked.Failed
        val match = o.get("match")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isNumber }?.asInt ?: return Asked.Failed
        return Asked.Made(Ask(id, secret, match))
    }

    /**
     * The app's answer as it is taken: waiting, allowed (with a code that pairs the page, where it is still to pair),
     * declined, wrong (a number pressed that the IDE did not show), gone.
     */
    data class AppAnswer(val state: String, val pairing: Pairing?)

    /** Takes the app's answer to `ask` (POST /api/remote/ide-asks/<id>/take); null where the server did not answer. Blocking. */
    fun answerOf(running: Running, ask: Ask): AppAnswer? {
        val o = call(running, "POST", "/api/remote/ide-asks/${FilamentHost.encode(ask.id)}/take", JsonObject().apply { addProperty("secret", ask.secret) }) ?: return null
        val state = o.get("state")?.takeIf { it.isJsonPrimitive }?.asString ?: return null
        val code = o.get("code")?.takeIf { it.isJsonPrimitive }?.asString
        val host = o.get("pageHost")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { PAGE_HOST.matches(it) }
        return AppAnswer(state, if (code != null && host != null) Pairing(code, host) else null)
    }

    /** A file at its place's last commit: its bytes, none where that commit holds no such file, or why it was not read. */
    class HeadSide(val bytes: ByteArray?, val error: String?)

    /**
     * A file's side at its place's last commit, as a checkout writes it (GET /api/git/branch?side=head,
     * src/adapters/git/inspect.js `headSideOf`), for the IDE's diff; null where the server did not answer. Blocking.
     */
    fun headSide(running: Running, cwd: String, place: String, path: String, old: String?): HeadSide? {
        val q = listOfNotNull("cwd" to cwd, "place" to place, "path" to path, old?.let { "old" to it }, "side" to "head")
            .joinToString("&") { (k, v) -> "$k=${FilamentHost.encode(v)}" }
        val o = call(running, "GET", "/api/git/branch?$q", null, Duration.ofSeconds(30)) ?: return null
        val base64 = o.get("base64")?.takeIf { it.isJsonPrimitive }?.asString
        return HeadSide(base64?.let { Base64.getDecoder().decode(it) }, o.get("error")?.takeIf { it.isJsonPrimitive }?.asString)
    }

    /** One call of the server's admin API as this computer's owner (`exchange`): its answer where it was a 200, else null. */
    private fun call(running: Running, method: String, path: String, body: JsonObject?, within: Duration = Duration.ofSeconds(5)): JsonObject? =
        exchange(running, method, path, body, within)?.takeIf { it.status == 200 }?.body

    /** What the server answered: its status, and its JSON object where it sent one. */
    private class Answer(val status: Int, val body: JsonObject?)

    /**
     * One call of the server's admin API as this computer's owner: the owner key from the data folder (made anew at each
     * start, readable by this account alone) in `x-filament-owner`, and `device`, the page's sign-in, where a press may
     * be asked (`write`). Null where it failed; anything but a 200 is logged by its status alone, never with what it
     * carried.
     */
    private fun exchange(running: Running, method: String, path: String, body: JsonObject?, within: Duration = Duration.ofSeconds(5), device: String? = null): Answer? {
        val key = try {
            Files.readString(dataDir().resolve("owner.key")).trim()
        } catch (e: Exception) {
            LOG.info("Filament's owner key could not be read: ${e.message}")
            return null
        }
        return try {
            val request = HttpRequest.newBuilder(URI.create(running.url + path))
                .timeout(within)
                .header("x-filament-owner", key)
                .header("content-type", "application/json")
                .apply { if (device != null) header("cookie", "$DEVICE_COOKIE=$device") }
                .method(method, if (body == null) HttpRequest.BodyPublishers.noBody() else HttpRequest.BodyPublishers.ofString(body.toString()))
                .build()
            val r = http.send(request, HttpResponse.BodyHandlers.ofString())
            if (r.statusCode() != 200) LOG.info("Filament answered $method $path with ${r.statusCode()}")
            Answer(r.statusCode(), runCatching { JsonParser.parseString(r.body()).takeIf { it.isJsonObject }?.asJsonObject }.getOrNull())
        } catch (e: Exception) {
            LOG.info("Filament did not answer $method $path: ${e.message}")
            null
        }
    }

    /**
     * The server listening for this data folder, or null: listening.json names it while it runs (src/cli/listening.js),
     * its process must be alive, and /health, which needs no key, must answer. Blocking: call it off the UI thread.
     */
    fun find(): Running? {
        val at = listening() ?: return null
        val (url, pid) = at
        return try {
            if (pid != null && ProcessHandle.of(pid).map { it.isAlive }.orElse(false) != true) return null
            val health = http.send(
                HttpRequest.newBuilder(URI.create("$url/health")).timeout(Duration.ofSeconds(3)).GET().build(),
                HttpResponse.BodyHandlers.ofString(),
            )
            if (health.statusCode() != 200) {
                LOG.info("Filament at $url answers /health with ${health.statusCode()}: ${health.body().take(200)}")
                return null
            }
            val version = JsonParser.parseString(health.body()).asJsonObject.get("version")?.asString ?: ""
            Running(at, version)
        } catch (e: Exception) {
            LOG.info("Filament at $url does not answer: ${e.message}")
            null
        }
    }

    /**
     * The address and process listening.json names for this data folder, read alone — no process looked at, no request
     * sent —, so it may be asked often (FilamentView's `follow`); null where it names none.
     */
    fun listening(): Listening? {
        val file = dataDir().resolve("listening.json")
        if (!Files.isRegularFile(file)) return null
        return try {
            val o = JsonParser.parseString(Files.readString(file)).asJsonObject
            val url = o.get("url")?.takeIf { it.isJsonPrimitive }?.asString?.trimEnd('/') ?: return null
            Listening(url, o.get("pid")?.takeIf { it.isJsonPrimitive }?.asLong)
        } catch (e: Exception) {
            null
        }
    }

    /**
     * Where Filament's server build is installed, as install.ps1 and install.sh install it: %LOCALAPPDATA%\filament on
     * Windows, $XDG_DATA_HOME/filament (~/.local/share/filament) elsewhere; each version a folder there, `current` the one
     * that runs.
     */
    fun serverBase(): Path {
        val home = System.getProperty("user.home")
        if (SystemInfo.isWindows) return Path.of(System.getenv("LOCALAPPDATA") ?: Path.of(home, "AppData", "Local").toString(), "filament")
        return Path.of(System.getenv("XDG_DATA_HOME")?.takeIf { it.isNotBlank() } ?: Path.of(home, ".local", "share").toString(), "filament")
    }

    /** The installed server build's launcher (bin/filament, or filament.cmd on Windows), or null where none is installed. */
    fun serverLauncher(): Path? =
        serverBase().resolve("current").resolve("bin").resolve(if (SystemInfo.isWindows) "filament.cmd" else "filament").takeIf { Files.isRegularFile(it) }

    /** The version `current` points at, from its build-info.json (scripts/dist-server.mjs MARKER); null where none is installed. */
    fun serverVersion(): String? = try {
        JsonParser.parseString(Files.readString(serverBase().resolve("current").resolve("build-info.json"))).asJsonObject
            .get("version")?.takeIf { it.isJsonPrimitive }?.asString
    } catch (e: Exception) {
        null
    }

    /**
     * The server build's command line run with `args`, as its launcher runs it (scripts/dist-server.mjs LAUNCHER): its own
     * Node on bin/filament.js — never through cmd.exe, whose quoting breaks a path with a space or a parenthesis in it.
     */
    fun serverCommand(vararg args: String): List<String>? {
        serverLauncher() ?: return null
        val current = serverBase().resolve("current")
        val node = current.resolve(if (SystemInfo.isWindows) Path.of("node", "node.exe") else Path.of("node", "bin", "node"))
        val script = current.resolve("bin").resolve("filament.js")
        if (!Files.isRegularFile(node) || !Files.isRegularFile(script)) return null
        return listOf(node.toString(), script.toString(), *args)
    }

    /**
     * The environment a program the plugin runs for Filament starts with: on macOS and Linux the person's login shell's
     * (an IDE opened from the Dock or a launcher has a bare PATH, where no coding agent installed with Homebrew or npm is
     * found), as the app's and a service's Filament have theirs.
     */
    fun environment(): Map<String, String> = if (SystemInfo.isWindows) System.getenv() else EnvironmentUtil.getEnvironmentMap()

    /** How to start the desktop app without a window, or null where it is not installed. */
    fun appStarter(): List<String>? {
        val app = appPath() ?: return null
        return if (SystemInfo.isMac) listOf("open", "-g", "-a", app.toString(), "--args", "--hidden") else listOf(app.toString(), "--hidden")
    }

    /**
     * How to start the installed Filament without a window, or null where none is installed — or the development one is
     * shown, which its checkout starts: the desktop app where it is installed, else the server build.
     */
    fun starter(): List<String>? = if (development) null else appStarter() ?: serverCommand("start")

    /**
     * How to open the desktop app's window, or null where it is not installed: a second launch shows the window of the one
     * that runs (desktop/main.js `launched`).
     */
    fun appOpener(): List<String>? {
        val app = appPath() ?: return null
        return if (SystemInfo.isMac) listOf("open", "-a", app.toString()) else listOf(app.toString())
    }

    /** Where the desktop app is installed: its program, or on a Mac its bundle; null where it is not. */
    fun appPath(): Path? {
        val home = System.getProperty("user.home")
        if (SystemInfo.isWindows) {
            val local = System.getenv("LOCALAPPDATA") ?: Path.of(home, "AppData", "Local").toString()
            return Path.of(local, "Programs", "filament", "Filament.exe").takeIf { Files.isRegularFile(it) }
        }
        if (SystemInfo.isMac) return listOf(Path.of("/Applications/Filament.app"), Path.of(home, "Applications", "Filament.app")).firstOrNull { Files.isDirectory(it) }
        return listOf(Path.of("/usr/bin/filament-desktop"), Path.of("/opt/Filament/filament-desktop")).firstOrNull { Files.isExecutable(it) }
    }

    /** Opens the desktop app's window; false where it is not installed or did not start. */
    fun openApp(): Boolean {
        val command = appOpener() ?: return false
        return try {
            ProcessBuilder(command).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start()
            true
        } catch (e: Exception) {
            LOG.warn("Could not open the Filament app: ${command.joinToString(" ")}", e)
            false
        }
    }

    /** Where what a start of Filament prints goes: the IDE's log folder. */
    val startLog: Path get() = Path.of(com.intellij.openapi.application.PathManager.getLogPath(), "filament-start.log")

    /**
     * Starts the installed Filament, its output in the IDE's log folder (`startLog`): the desktop app where it is
     * installed; else the server build, as the plugin's own (FILAMENT_SUPERVISOR=plugin: the plugin starts it again
     * when it ends, src/cli/commands.js `restart`), on the data folder the plugin reads, cut loose from the IDE (nohup)
     * so it outlives it. The process started, or null where none could be.
     */
    fun start(): Process? {
        if (development) return null
        appStarter()?.let { return launch(it, emptyMap()) }
        val command = serverCommand("start", "--data-dir", dataDir().toString()) ?: return null
        return launch(if (SystemInfo.isWindows) command else listOf("nohup") + command, mapOf("FILAMENT_SUPERVISOR" to "plugin"))
    }

    private fun launch(command: List<String>, env: Map<String, String>): Process? = try {
        Files.createDirectories(startLog.parent)
        val vars = environment() + env
        ProcessBuilder(command).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(startLog.toFile()))
            .apply { environment().run { clear(); putAll(vars) } }
            .start()
    } catch (e: Exception) {
        LOG.warn("Could not start Filament: ${command.joinToString(" ")}", e)
        null
    }

    /** What starts Filament again once it stops (GET /api/state `supervisor`): "desktop", "plugin", a service's, or null. */
    fun supervisor(running: Running): String? =
        call(running, "GET", "/api/state", null)?.get("supervisor")?.takeIf { it.isJsonPrimitive }?.asString

    /** Turns Filament's usage statistics on or off (`telemetry.enabled`, Settings › Data and privacy); false where it did not take it. */
    fun setTelemetry(running: Running, on: Boolean): Boolean =
        call(running, "PATCH", "/api/config/fields", JsonObject().apply { add("set", JsonObject().apply { addProperty("telemetry.enabled", on) }) }) != null

    /** How an ask to stop once idle went: stopping, held by what runs on it (409), or no answer — gone, maybe. */
    enum class Stop { STOPPING, BUSY, NO_ANSWER }

    /** Asks Filament to stop once nothing runs on it (POST /api/shutdown `ifIdle`, as Settings › About's Restart). */
    fun stopIfIdle(running: Running): Stop {
        val a = exchange(running, "POST", "/api/shutdown", JsonObject().apply { addProperty("ifIdle", true) }) ?: return Stop.NO_ANSWER
        return when (a.status) {
            200 -> Stop.STOPPING
            409 -> Stop.BUSY
            else -> Stop.NO_ANSWER
        }
    }
}
