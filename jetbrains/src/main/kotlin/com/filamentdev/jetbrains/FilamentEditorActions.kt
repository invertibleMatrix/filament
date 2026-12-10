package com.filamentdev.jetbrains

import com.intellij.codeInsight.daemon.impl.HighlightInfo
import com.intellij.lang.annotation.HighlightSeverity
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.editor.Editor
import com.intellij.openapi.editor.impl.DocumentMarkupModel
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.io.FileUtil
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.wm.ToolWindowManager

/**
 * The editor's way into Filament: what the person points at — a selection, a problem the IDE marks — put in the message
 * box of the Filament tool window, below what it holds and sent by no one but them (src/ui/harness/lib/host-profile.js
 * `composedIn`). The tool window opens if it was closed; words sent before its page loads wait for it (FilamentView).
 */
object FilamentCompose {
    fun send(project: Project, text: String) {
        val window = ToolWindowManager.getInstance(project).getToolWindow("Filament") ?: return
        window.activate { project.getUserData(FilamentToolWindowFactory.SIDEBAR)?.compose(text) }
    }

    /** The file as the project's chats name it: its path under the project's folder, else its whole path. */
    fun pathOf(project: Project, file: VirtualFile): String =
        project.basePath?.let { FileUtil.getRelativePath(it, file.path, '/') }?.takeUnless { it.startsWith("..") } ?: file.path

    /** Lines `first` to `last` (1-based) as words: "line 7", "lines 7–12". */
    fun linesWords(first: Int, last: Int) = if (first == last) "line $first" else "lines $first–$last"

    /**
     * The most code put in the box: the page takes 60,000 characters from the IDE (host-profile.js `COMPOSE_MAX`), the
     * words around the code among them.
     */
    private const val CODE_MAX = 50_000

    /**
     * `code` as a block in the message, fenced past any run of backticks it holds; null past CODE_MAX, where the words
     * name its file and lines alone, which the agent reads itself.
     */
    fun block(file: VirtualFile, code: String): String? {
        if (code.length > CODE_MAX) return null
        val fence = "`".repeat(maxOf(3, (Regex("`+").findAll(code).maxOfOrNull { it.value.length } ?: 0) + 1))
        return "$fence${file.extension.orEmpty()}\n$code\n$fence\n"
    }

    fun fileOf(e: AnActionEvent, editor: Editor): VirtualFile? =
        e.getData(CommonDataKeys.VIRTUAL_FILE) ?: FileDocumentManager.getInstance().getFile(editor.document)
}

/** Ask Filament about the selection: its file, its lines and the code. */
class AskFilamentAction : AnAction(), DumbAware {
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val editor = e.getData(CommonDataKeys.EDITOR) ?: return
        val file = FilamentCompose.fileOf(e, editor) ?: return
        val selection = editor.selectionModel
        val code = selection.selectedText?.takeIf { it.isNotBlank() } ?: return
        val doc = editor.document
        val first = doc.getLineNumber(selection.selectionStart) + 1
        val last = doc.getLineNumber(maxOf(selection.selectionStart, selection.selectionEnd - 1)) + 1
        val where = "`${FilamentCompose.pathOf(project, file)}`, ${FilamentCompose.linesWords(first, last)}"
        FilamentCompose.send(project, FilamentCompose.block(file, code)?.let { "$where:\n$it" } ?: "$where\n")
    }

    override fun update(e: AnActionEvent) {
        e.presentation.isEnabledAndVisible = e.project != null && e.getData(CommonDataKeys.EDITOR)?.selectionModel?.hasSelection() == true
    }

    override fun getActionUpdateThread() = ActionUpdateThread.BGT
}

/** Fix with Filament: the errors and warnings the IDE marks on the caret's line, with the line itself. */
class FixWithFilamentAction : AnAction(), DumbAware {
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val editor = e.getData(CommonDataKeys.EDITOR) ?: return
        val file = FilamentCompose.fileOf(e, editor) ?: return
        val problems = problemsAt(project, editor).takeIf { it.isNotEmpty() } ?: return
        val doc = editor.document
        val line = doc.getLineNumber(editor.caretModel.offset)
        val code = doc.getText(com.intellij.openapi.util.TextRange(doc.getLineStartOffset(line), doc.getLineEndOffset(line)))
        val listed = problems.joinToString("\n") { "- ${it.severity.name.lowercase().replaceFirstChar(Char::uppercase)}: ${it.description}" }
        FilamentCompose.send(
            project,
            "Fix this in `${FilamentCompose.pathOf(project, file)}`, ${FilamentCompose.linesWords(line + 1, line + 1)}:\n$listed\n" +
                FilamentCompose.block(file, code).orEmpty(),
        )
    }

    override fun update(e: AnActionEvent) {
        val project = e.project
        val editor = e.getData(CommonDataKeys.EDITOR)
        e.presentation.isEnabledAndVisible = project != null && editor != null && problemsAt(project, editor).isNotEmpty()
    }

    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    /** The errors and warnings the IDE's analysis marks on the caret's line, each once. */
    private fun problemsAt(project: Project, editor: Editor): List<HighlightInfo> {
        val doc = editor.document
        val line = doc.getLineNumber(editor.caretModel.offset)
        val start = doc.getLineStartOffset(line)
        val end = doc.getLineEndOffset(line)
        val markup = DocumentMarkupModel.forDocument(doc, project, false) ?: return emptyList()
        return markup.allHighlighters.asSequence()
            .mapNotNull { HighlightInfo.fromRangeHighlighter(it) }
            .filter { it.severity >= HighlightSeverity.WARNING && !it.description.isNullOrBlank() && it.startOffset <= end && it.endOffset >= start }
            .distinctBy { it.description }
            .toList()
    }
}
