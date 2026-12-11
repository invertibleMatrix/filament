package com.filamentdev.jetbrains.terminal

import com.filamentdev.jetbrains.FilamentTerminal
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.project.Project
import com.intellij.terminal.frontend.toolwindow.TerminalToolWindowTabsManager

private val LOG = logger<IdeTerminal>()

/**
 * The IDE's Terminal through its tabs manager: a tab as the Terminal pane's + opens one, in the terminal the person chose
 * (the older TerminalToolWindowManager opened the classic one whatever they chose). The pane comes forward, focused, and
 * the shell starts once the tab is on screen. The API is the Terminal's experimental one: an IDE that changed it answers
 * false, and the page opens its own terminal, rather than the call failing in the IDE.
 */
class IdeTerminal : FilamentTerminal {
    override fun open(project: Project, folder: String, name: String): Boolean = try {
        TerminalToolWindowTabsManager.getInstance(project).createTabBuilder()
            .workingDirectory(folder)
            .tabName(name)
            .requestFocus(true)
            .deferSessionStartUntilUiShown(true)
            .createTab()
        true
    } catch (e: Exception) {
        LOG.info("The IDE's Terminal did not open a shell in $folder: ${e.message}")
        false
    } catch (e: LinkageError) {
        LOG.warn("This IDE's Terminal tab API is not the one the plugin was built with", e)
        false
    }
}
