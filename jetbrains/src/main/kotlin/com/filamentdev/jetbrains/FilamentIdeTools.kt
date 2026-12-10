package com.filamentdev.jetbrains

import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.ide.plugins.PluginManagerCore
import com.intellij.ide.util.PropertiesComponent
import com.intellij.notification.NotificationAction
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ApplicationNamesInfo
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.extensions.PluginId
import com.intellij.openapi.options.SearchableConfigurable
import com.intellij.openapi.options.ShowSettingsUtil
import com.intellij.openapi.project.Project
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The IDE's own tools for Filament's agents (the owner's choice of 12-10): the IDE's MCP server, JetBrains' mcpserver
 * plugin, made a connector of the IDE's project folder in Filament, so every chat there — in this IDE, the desktop app or
 * a browser — may ask the IDE for its inspections, symbols, refactors and run configurations. The person says yes once,
 * in the IDE, and may change it in the tool window's ⋮; the IDE's own switch for its server, its consent and its
 * per-tool switches still hold. The IDE's tools that do what every agent's own do are turned off in Filament
 * (`TOOLS_OFF`), and the connector is steady: Filament names its tools whether or not the IDE answers
 * (src/services/mcp-listings.js), so the IDE opening or closing moves no chat's prompt.
 *
 * What the plugin wrote for each folder is kept (`written`): it writes again only where its own entry changes (the
 * IDE's port, a newer plugin's), so what the person changed of the connector in Filament — its tools, its note, its
 * removal — stands, and a connector of that name the person made is never written over.
 */
object FilamentIdeTools {
    private val LOG = logger<FilamentIdeTools>()
    private const val CHOICE_KEY = "filament.ideTools"
    private const val WRITTEN_KEY = "filament.ideTools.written"
    private val MCP_PLUGIN = PluginId.getId("com.intellij.mcpServer")
    /** The IDE's MCP Server settings page. */
    private const val MCP_SETTINGS = "com.intellij.mcpserver.settings"

    /**
     * The IDE's tools that do what every agent's own tools do — reading, listing, writing and patching files, searching
     * their text and names, a shell, git's state — which no agent is given.
     */
    val TOOLS_OFF = listOf(
        "read_file", "list_directory_tree", "create_new_file", "apply_patch",
        "search_file", "search_regex", "search_text", "execute_terminal_command", "git_status", "get_repositories",
    )

    /** The person was asked in this run of the IDE: once a run at most, where they answered neither way. */
    private val asked = AtomicBoolean(false)

    /** Whether this IDE has an MCP server of its own to offer: JetBrains' mcpserver plugin, on. */
    fun available(): Boolean = PluginManagerCore.isPluginInstalled(MCP_PLUGIN) && !PluginManagerCore.isDisabled(MCP_PLUGIN)

    /** Whether the person lets Filament's agents use the IDE's tools: null where they have not said. */
    var choice: Boolean?
        get() = PropertiesComponent.getInstance().getValue(CHOICE_KEY)?.let { it == "yes" }
        private set(v) = PropertiesComponent.getInstance().setValue(CHOICE_KEY, v?.let { if (it) "yes" else "no" })

    /** What the plugin last wrote, by folder: the connector's entry as it was written there. */
    private fun written(): MutableMap<String, JsonObject> {
        val raw = PropertiesComponent.getInstance().getValue(WRITTEN_KEY) ?: return mutableMapOf()
        return try {
            JsonParser.parseString(raw).asJsonObject.entrySet().filter { it.value.isJsonObject }.associate { it.key to it.value.asJsonObject }.toMutableMap()
        } catch (e: Exception) {
            mutableMapOf()
        }
    }

    @Synchronized
    private fun remember(folder: String, entry: JsonObject?) {
        val all = written()
        if (entry == null) all.remove(folder) else all[folder] = entry
        PropertiesComponent.getInstance().setValue(WRITTEN_KEY, JsonObject().apply { all.forEach { (k, v) -> add(k, v) } }.toString(), "{}")
    }

    /** The IDE's name as a Filament connector's may be: a-z, 0-9 and -, a letter first, 32 at most ("rider", "idea"). */
    fun connectorName(): String {
        val words = ApplicationNamesInfo.getInstance().productName.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')
        val name = if (words.firstOrNull()?.isLetter() == true) words else "ide-$words"
        return name.take(32).trimEnd('-')
    }

    /** The connector as Filament keeps it for the project: the IDE's server over streamable HTTP, steady, its note, the tools off. */
    fun entry(port: Int): JsonObject {
        val ide = ApplicationNamesInfo.getInstance().productName
        return JsonObject().apply {
            addProperty("url", "http://127.0.0.1:$port/stream")
            addProperty("type", "http")
            addProperty("steady", true)
            addProperty(
                "note",
                "$ide's own tools for this project: inspections and problems, symbols and usages, refactors, formatting, " +
                    "run configurations and builds, and its plugins' own. Give projectPath as the project's folder. They answer " +
                    "while $ide has the project open.",
            )
            add("toolsOff", JsonArray().apply { TOOLS_OFF.forEach(::add) })
        }
    }

    /**
     * The project's connector kept as the person's choice and the IDE's server stand: written where they allow it, the
     * server is on and the plugin's own entry changed since it last wrote it; taken away where they do not; asked once
     * where they have not said. Run as a page of Filament's loads, signed in (FilamentView), whose sign-in presses for
     * it; one at a time, as each of the IDE's pages loads. Blocking: off the UI thread.
     */
    @Synchronized
    fun sync(project: Project, running: FilamentServer.Running) {
        if (project.isDisposed || !available()) return
        val folder = FilamentHost.folderOf(project) ?: return
        when (choice) {
            null -> ask(project)
            false -> drop(project, running, folder)
            true -> {
                // One the person allowed whose server is off now is left as Filament keeps it: its calls say it does not
                // answer, and no chat's prompt moves; it is written once the server is on.
                val state = IdeMcpServer.state()
                if (!state.enabled) return
                val entry = entry(state.port)
                if (written()[folder] == entry) return
                val name = connectorName()
                val (scope, spec) = FilamentServer.projectConnector(running, folder, name) ?: return
                if (spec != null && written()[folder] == null && spec.get("url") != entry.get("url")) {
                    LOG.info("$folder has a connector named $name of its own: the IDE's tools are not written over it")
                    return
                }
                when (FilamentServer.putConnector(running, scope, name, entry)) {
                    FilamentServer.Write.DONE -> remember(folder, entry)
                    FilamentServer.Write.NEEDS_PRESS -> pressNeeded(project, true)
                    // Tried again as a page loads next.
                    FilamentServer.Write.FAILED -> {}
                }
            }
        }
    }

    /** The connector the plugin wrote for `folder` taken away; nothing where it wrote none. */
    private fun drop(project: Project, running: FilamentServer.Running, folder: String) {
        if (written()[folder] == null) return
        val name = connectorName()
        val (scope, spec) = FilamentServer.projectConnector(running, folder, name) ?: return
        if (spec == null) return remember(folder, null)
        when (FilamentServer.deleteConnector(running, scope, name)) {
            FilamentServer.Write.DONE -> remember(folder, null)
            FilamentServer.Write.NEEDS_PRESS -> pressNeeded(project, false)
            FilamentServer.Write.FAILED -> {}
        }
    }

    /** The person was told in this run of the IDE that Filament wants their press for the IDE's tools. */
    private val toldPress = AtomicBoolean(false)

    /**
     * Filament refused the plugin's write for want of the person's press: the desktop app holds its key, and the IDE's
     * page signed in without it (its pairing made while the plugin's own Filament ran). The app is asked to let the IDE
     * press (FilamentAllow), which tells the person where; its Allow tries the write again. Said here once a run, and only
     * where the person turned the IDE's ask away in the app: a page still to sign in writes again once it has.
     */
    private fun pressNeeded(project: Project, adding: Boolean) {
        val running = FilamentServer.find() ?: return
        FilamentAllow.check(running)
        if (FilamentAllow.asking() || !FilamentAllow.declined(running.url) || toldPress.getAndSet(true)) return
        val ide = ApplicationNamesInfo.getInstance().productName
        ApplicationManager.getApplication().invokeLater({
            if (project.isDisposed) return@invokeLater
            NotificationGroupManager.getInstance().getNotificationGroup("Filament")
                .createNotification(
                    if (adding) "Filament didn't add $ide's tools yet" else "Filament still offers $ide's tools",
                    "While the Filament app runs, a change to what agents may run needs your press, and the app didn't let " +
                        "$ide in. " + (if (adding) "Ask again from Filament's notification or panel, or add them in the app." else "Remove the connector in the app's Library › Plugins & Connectors."),
                    NotificationType.INFORMATION,
                )
                .notify(project)
        }, ModalityState.nonModal())
    }

    /**
     * The person's choice changed, here or in the ⋮: kept, and the connector made to follow it — on a no, in every
     * folder the plugin wrote it for, open in this IDE or not.
     */
    fun choose(project: Project, allow: Boolean) {
        choice = allow
        // The IDE's own server is off: its settings open, where the person turns it on (and gives the IDE's consent).
        if (allow && !IdeMcpServer.state().enabled) {
            ShowSettingsUtil.getInstance().showSettingsDialog(project, { (it as? SearchableConfigurable)?.id == MCP_SETTINGS }, null)
        }
        ApplicationManager.getApplication().executeOnPooledThread {
            val running = FilamentServer.find() ?: return@executeOnPooledThread
            synchronized(this) { if (allow) sync(project, running) else written().keys.forEach { drop(project, running, it) } }
        }
    }

    private fun ask(project: Project) {
        if (asked.getAndSet(true)) return
        val ide = ApplicationNamesInfo.getInstance().productName
        ApplicationManager.getApplication().invokeLater({
            if (project.isDisposed) return@invokeLater
            NotificationGroupManager.getInstance().getNotificationGroup("Filament")
                .createNotification(
                    "Let Filament's agents use $ide's tools?",
                    "Its inspections, symbols, refactors and run configurations, for this project's chats in Filament. " +
                        "Reading, searching and editing files and the terminal stay the agents' own. You can change this in the " +
                        "Filament tool window's ⋮.",
                    NotificationType.INFORMATION,
                )
                .addAction(NotificationAction.createSimpleExpiring("Allow") { choose(project, true) })
                .addAction(NotificationAction.createSimpleExpiring("Don't allow") { choose(project, false) })
                .notify(project)
        }, ModalityState.nonModal())
    }
}
