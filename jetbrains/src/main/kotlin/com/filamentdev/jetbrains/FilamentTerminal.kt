package com.filamentdev.jetbrains

import com.intellij.openapi.extensions.ExtensionPointName
import com.intellij.openapi.project.Project

/**
 * The IDE's Terminal, which Filament's page opens in place of a terminal of its own (the Terminal pane's +). Given by the
 * plugin's `terminal` content module (jetbrains/terminal), which loads only where the IDE has the Terminal's frontend: the
 * Terminal's tab API is there alone. None here, and the page keeps its own terminals (FilamentHost.terminalHere).
 */
interface FilamentTerminal {
    /** A new shell tab in the IDE's Terminal, in `folder`, shown and focused; false where the IDE could not open one. */
    fun open(project: Project, folder: String, name: String): Boolean

    companion object {
        private val EP = ExtensionPointName<FilamentTerminal>("com.filamentdev.filament.terminal")

        /** The IDE's Terminal, or null where the `terminal` module did not load. */
        fun here(): FilamentTerminal? = EP.extensionList.firstOrNull()
    }
}
