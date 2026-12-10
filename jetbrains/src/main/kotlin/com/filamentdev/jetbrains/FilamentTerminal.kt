package com.filamentdev.jetbrains

import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.project.Project
import org.jetbrains.plugins.terminal.TerminalToolWindowManager

/**
 * The IDE's Terminal, which Filament's page opens in place of a terminal of its own (the Terminal pane's +). Its own
 * class, read only where the Terminal plugin is there (plugin.xml's optional dependency; FilamentHost.terminalHere).
 */
object FilamentTerminal {
    private val LOG = logger<FilamentTerminal>()

    /**
     * A new shell tab in the IDE's Terminal, in `folder`, shown and focused; false where the IDE could not open one.
     * Through the Terminal's manager, which 2026.3 marks deprecated: its successor, TerminalToolWindowTabsManager, is in
     * the Terminal's `intellij.terminal.frontend` module, which a plugin reaches only from a content module of its own
     * that depends on it — the plugin's build makes none yet.
     */
    @Suppress("DEPRECATION")
    fun open(project: Project, folder: String, name: String): Boolean = try {
        TerminalToolWindowManager.getInstance(project).createShellWidget(folder, name, true, true)
        true
    } catch (e: Exception) {
        LOG.info("The IDE's Terminal did not open a shell in $folder: ${e.message}")
        false
    }
}
