package com.filamentdev.jetbrains

import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.FileEditorPolicy
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.fileEditor.FileEditorState
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.fileTypes.FileType
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.UserDataHolderBase
import com.intellij.openapi.util.IconLoader
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.testFramework.LightVirtualFile
import java.beans.PropertyChangeListener
import javax.swing.Icon
import javax.swing.JComponent

/** Filament's icon, the tool window's and its tabs'. */
object FilamentIcons {
    @JvmField
    val Filament: Icon = IconLoader.getIcon("/icons/filament.svg", FilamentIcons::class.java)
}

/** The kind of Filament's tabs, for their icon and name alone: they hold no text. */
object FilamentFileType : FileType {
    override fun getName() = "Filament"
    override fun getDescription() = "Filament"
    override fun getDefaultExtension() = ""
    override fun getIcon() = FilamentIcons.Filament
    override fun isBinary() = true
    override fun isReadOnly() = true
}

/** A Filament tab: the page at `route` under the running server, as `/ui/harness.html#/`. */
class FilamentFile(title: String, val route: String) : LightVirtualFile(title, FilamentFileType, "") {
    init {
        isWritable = false
    }

    /** Whether it is the full page, the harness's — not a page it opened (its console, docs). */
    val full get() = route.startsWith(FilamentTabs.HOME.substringBefore('#'))
}

/** Filament's editor tabs in the centre of the IDE: the full page, and the pages it opens (its console, docs). */
object FilamentTabs {
    const val HOME = "/ui/harness.html#/"

    /** Opens the tab showing `route`, or brings forward the one that already does. */
    fun open(project: Project, route: String = HOME, title: String = "Filament") {
        val manager = FileEditorManager.getInstance(project)
        val open = manager.openFiles.filterIsInstance<FilamentFile>()
        val same = open.firstOrNull { it.route == route }
        // The full page is one tab: asked for again on another chat, it moves to that chat instead of opening a second.
        val home = if (route.startsWith(HOME.substringBefore('#'))) open.firstOrNull { it.full } else null
        when {
            same != null -> OpenFileDescriptor(project, same).navigate(true)
            home != null -> {
                OpenFileDescriptor(project, home).navigate(true)
                manager.getAllEditors(home).filterIsInstance<FilamentEditor>().forEach { it.view.go(route) }
            }
            else -> OpenFileDescriptor(project, FilamentFile(title, route)).navigate(true)
        }
    }
}

class FilamentEditorProvider : FileEditorProvider, DumbAware {
    override fun accept(project: Project, file: VirtualFile) = file is FilamentFile
    override fun createEditor(project: Project, file: VirtualFile): FileEditor = FilamentEditor(project, file as FilamentFile)
    override fun getEditorTypeId() = "filament-page"
    override fun getPolicy() = FileEditorPolicy.HIDE_DEFAULT_EDITOR
}

class FilamentEditor(project: Project, private val file: FilamentFile) : UserDataHolderBase(), FileEditor {
    private val disposable = Disposer.newDisposable("Filament tab")
    val view = FilamentView(project, file.route, disposable)

    override fun getComponent(): JComponent = view.component
    override fun getPreferredFocusedComponent(): JComponent = view.component
    override fun getName() = "Filament"
    override fun getFile(): VirtualFile = file
    override fun setState(state: FileEditorState) {}
    override fun isModified() = false
    override fun isValid() = true
    override fun addPropertyChangeListener(listener: PropertyChangeListener) {}
    override fun removePropertyChangeListener(listener: PropertyChangeListener) {}
    override fun dispose() = Disposer.dispose(disposable)
}
