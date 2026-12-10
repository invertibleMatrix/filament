package com.filamentdev.jetbrains

import com.intellij.icons.AllIcons
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.DefaultActionGroup
import com.intellij.openapi.actionSystem.ToggleAction
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.FileEditorManagerEvent
import com.intellij.openapi.fileEditor.FileEditorManagerListener
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Key
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.openapi.wm.ToolWindowManager
import com.intellij.openapi.wm.ex.ToolWindowManagerListener
import com.intellij.ui.BadgeIconSupplier
import com.intellij.ui.content.ContentFactory

/** The project's Filament tool window: Filament on this project's folder, at the IDE's side. */
class FilamentToolWindowFactory : ToolWindowFactory, DumbAware {
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val view = FilamentView(project, routeFor(project), toolWindow.disposable)
        project.putUserData(SIDEBAR, view)
        toolWindow.contentManager.addContent(ContentFactory.getInstance().createContent(view.component, "", false))
        toolWindow.setTitleActions(listOf(OpenFullViewAction(), ReloadAction()))
        toolWindow.setAdditionalGearActions(DefaultActionGroup(IdeToolsAction(), OffScreenAction(), DevelopmentAction()))
        // One Filament at a time: the full page coming forward in the editor — Open Full View, its tab chosen — hides
        // this one, whose page stays as it was, shown again with the tool window.
        project.messageBus.connect(toolWindow.disposable).subscribe(FileEditorManagerListener.FILE_EDITOR_MANAGER, object : FileEditorManagerListener {
            override fun selectionChanged(event: FileEditorManagerEvent) {
                if ((event.newFile as? FilamentFile)?.full == true) hide(project)
            }
        })
    }

    companion object {
        val SIDEBAR: Key<FilamentView> = Key.create("filament.sidebar")
        private const val ID = "Filament"

        /** The tool window hidden, where it shows: the full page shows Filament in its place. */
        fun hide(project: Project) {
            ToolWindowManager.getInstance(project).getToolWindow(ID)?.takeIf { it.isVisible }?.hide()
        }
        private val BADGED = BadgeIconSupplier(FilamentIcons.Filament)

        /**
         * The tool window's icon marked while something of the project's needs the person — a card, a question, a failure
         * (the page's Now, FilamentHost's `attention`) —, plain again once nothing does. Its page tells it once it has
         * loaded, so the mark shows from the first time Filament is opened in the window; a hidden tool window keeps it.
         */
        fun attention(project: Project, needs: Int) {
            ApplicationManager.getApplication().invokeLater({
                if (project.isDisposed) return@invokeLater
                ToolWindowManager.getInstance(project).getToolWindow(ID)?.setIcon(if (needs > 0) BADGED.warningIcon else BADGED.originalIcon)
            }, ModalityState.any())
        }

        /** A new chat in the project's folder (src/ui/harness/lib/router.js `#/new/<folder>`), or Filament's start where it has none. */
        fun routeFor(project: Project): String {
            val folder = FilamentHost.folderOf(project) ?: return FilamentTabs.HOME
            return FilamentTabs.HOME + "new/" + FilamentHost.encode(folder)
        }
    }
}

/**
 * One Filament at a time, the other way (the owner's of 12-11: the right bar's icon "opens the filament again even if
 * it is opened in full"): the tool window shown while the full page is in front of an editor goes again, and the full
 * page takes the focus — Filament is in sight already. With the full page behind a file, the tool window shows Filament
 * beside it.
 */
class FilamentToolWindowListener(private val project: Project) : ToolWindowManagerListener {
    override fun toolWindowShown(toolWindow: ToolWindow) {
        if (toolWindow.id != "Filament") return
        val full = FileEditorManager.getInstance(project).selectedFiles.filterIsInstance<FilamentFile>().firstOrNull { it.full } ?: return
        ApplicationManager.getApplication().invokeLater({
            if (project.isDisposed) return@invokeLater
            FilamentToolWindowFactory.hide(project)
            OpenFileDescriptor(project, full).navigate(true)
        }, ModalityState.nonModal())
    }
}

/** Opens the full Filament in an editor tab, on the chat the tool window shows, the tool window hidden in its place. */
class OpenFullViewAction : AnAction("Open Full View", "Open Filament in an editor tab, on the chat shown here", AllIcons.General.ExpandComponent), DumbAware {
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val shown = project.getUserData(FilamentToolWindowFactory.SIDEBAR)?.current()
        FilamentTabs.open(project, shown?.takeIf { it.startsWith("/ui/harness.html") } ?: FilamentTabs.HOME)
        // Its tab already in front changes no selection, which hides the tool window otherwise.
        FilamentToolWindowFactory.hide(project)
    }

    override fun update(e: AnActionEvent) {
        e.presentation.isEnabled = e.project != null
    }

    override fun getActionUpdateThread() = ActionUpdateThread.BGT
}

class ReloadAction : AnAction("Reload Filament", "Load Filament's page again", AllIcons.Actions.Refresh), DumbAware {
    override fun actionPerformed(e: AnActionEvent) {
        e.project?.getUserData(FilamentToolWindowFactory.SIDEBAR)?.reload()
    }

    override fun getActionUpdateThread() = ActionUpdateThread.BGT
}

/** Whether Filament's agents may use the IDE's own tools (FilamentIdeTools): the person's yes or no, changed here. */
class IdeToolsAction : ToggleAction("Let Filament's Agents Use the IDE's Tools", "Inspections, symbols, refactors and run configurations, for this project's chats in Filament (the IDE's MCP server)", null), DumbAware {
    override fun isSelected(e: AnActionEvent) = FilamentIdeTools.choice == true
    override fun setSelected(e: AnActionEvent, state: Boolean) {
        e.project?.let { FilamentIdeTools.choose(it, state) }
    }

    override fun update(e: AnActionEvent) {
        super.update(e)
        e.presentation.isVisible = FilamentIdeTools.available()
    }

    override fun getActionUpdateThread() = ActionUpdateThread.BGT
}

/** JetBrains draws embedded pages off-screen by default; Filament's draw into a window of their own unless this is on. */
class OffScreenAction : ToggleAction("Draw Pages Off-Screen", "Draw Filament's pages off-screen, as JetBrains' embedded browser does by default (reopens them)", null), DumbAware {
    override fun isSelected(e: AnActionEvent) = FilamentView.offScreen()
    override fun setSelected(e: AnActionEvent, state: Boolean) = FilamentView.setOffScreen(state)
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
}

/** For working on Filament itself: the pages show the Filament a checkout runs (its Filament-dev data folder). */
class DevelopmentAction : ToggleAction("Show the Development Filament", "Show the Filament a checkout of Filament runs, on its Filament-dev data folder (reopens the pages)", null), DumbAware {
    override fun isSelected(e: AnActionEvent) = FilamentServer.development
    override fun setSelected(e: AnActionEvent, state: Boolean) = FilamentView.setDevelopment(state)
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
}
