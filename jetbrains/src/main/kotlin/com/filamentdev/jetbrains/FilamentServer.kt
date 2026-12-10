package com.filamentdev.jetbrains

import com.google.gson.JsonParser
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.util.SystemInfo
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration

/**
 * The Filament on this computer: where its data folder is, whether a server listens there, and the installed program
 * that starts one. The plugin never runs a server of its own: it shows the one the desktop app, a service or
 * `filament start` runs, so every IDE window, the app and a browser share its chats and running turns.
 */
object FilamentServer {
    private val LOG = logger<FilamentServer>()

    /** A server that answers: its address as listening.json gives it, and its version. */
    data class Running(val url: String, val version: String)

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

    /**
     * Filament's data folder, as src/services/config/paths.js resolves it: FILAMENT_DATA_DIR, else %APPDATA%\Filament on
     * Windows and the XDG config folder's `filament` elsewhere (macOS too). `-Dfilament.dataDir` points the plugin at
     * another one, a checkout's Filament-dev while Filament itself is being worked on.
     */
    fun dataDir(): Path {
        System.getProperty("filament.dataDir")?.takeIf { it.isNotBlank() }?.let { return Path.of(it) }
        System.getenv("FILAMENT_DATA_DIR")?.takeIf { it.isNotBlank() }?.let { return Path.of(it) }
        val home = System.getProperty("user.home")
        if (SystemInfo.isWindows) return Path.of(System.getenv("APPDATA") ?: Path.of(home, "AppData", "Roaming").toString(), "Filament")
        val config = System.getenv("XDG_CONFIG_HOME")?.takeIf { it.isNotBlank() } ?: Path.of(home, ".config").toString()
        return Path.of(config, "filament")
    }

    /**
     * The server listening for this data folder, or null: listening.json names it while it runs (src/cli/listening.js),
     * its process must be alive, and /health, which needs no key, must answer. Blocking: call it off the UI thread.
     */
    fun find(): Running? {
        val file = dataDir().resolve("listening.json")
        if (!Files.isRegularFile(file)) return null
        return try {
            val o = JsonParser.parseString(Files.readString(file)).asJsonObject
            val url = o.get("url")?.asString?.trimEnd('/') ?: return null
            val pid = o.get("pid")?.asLong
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
            Running(url, version)
        } catch (e: Exception) {
            LOG.info("Filament at ${file.parent} does not answer: ${e.message}")
            null
        }
    }

    /** How to start the installed Filament without a window, or null where none is installed. */
    fun starter(): List<String>? {
        val home = System.getProperty("user.home")
        if (SystemInfo.isWindows) {
            val local = System.getenv("LOCALAPPDATA") ?: Path.of(home, "AppData", "Local").toString()
            val app = Path.of(local, "Programs", "filament", "Filament.exe")
            if (Files.isRegularFile(app)) return listOf(app.toString(), "--hidden")
            val server = Path.of(local, "filament", "current", "bin", "filament.cmd")
            if (Files.isRegularFile(server)) return listOf("cmd.exe", "/c", server.toString(), "start")
            return null
        }
        if (SystemInfo.isMac) {
            for (app in listOf(Path.of("/Applications/Filament.app"), Path.of(home, "Applications", "Filament.app"))) {
                if (Files.isDirectory(app)) return listOf("open", "-g", "-a", app.toString(), "--args", "--hidden")
            }
        }
        val dataHome = System.getenv("XDG_DATA_HOME")?.takeIf { it.isNotBlank() } ?: Path.of(home, ".local", "share").toString()
        val server = Path.of(dataHome, "filament", "current", "bin", "filament")
        return if (Files.isRegularFile(server)) listOf(server.toString(), "start") else null
    }

    /** Starts the installed Filament, its output in the IDE's log folder; false where it could not. */
    fun start(): Boolean {
        val command = starter() ?: return false
        return try {
            val log = Path.of(com.intellij.openapi.application.PathManager.getLogPath(), "filament-start.log").toFile()
            ProcessBuilder(command).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(log)).start()
            true
        } catch (e: Exception) {
            LOG.warn("Could not start Filament: ${command.joinToString(" ")}", e)
            false
        }
    }
}
