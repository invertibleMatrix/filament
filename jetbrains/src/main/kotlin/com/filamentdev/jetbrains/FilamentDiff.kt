package com.filamentdev.jetbrains

import com.filamentdev.jetbrains.FilamentHost.text
import com.google.gson.JsonObject
import com.intellij.diff.DiffContentFactory
import com.intellij.diff.DiffDialogHints
import com.intellij.diff.DiffManager
import com.intellij.diff.chains.DiffRequestProducer
import com.intellij.diff.chains.DiffRequestProducerException
import com.intellij.diff.chains.SimpleDiffRequestChain
import com.intellij.diff.contents.DiffContent
import com.intellij.diff.requests.DiffRequest
import com.intellij.diff.requests.SimpleDiffRequest
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.fileTypes.FileType
import com.intellij.openapi.fileTypes.FileTypeManager
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.UserDataHolder
import com.intellij.openapi.vfs.LocalFileSystem
import java.nio.file.Path

/**
 * A place's changed files in the IDE's diff viewer, as the Changes pane's rows open them (src/ui/harness/panes/changes.js):
 * each file at its place's last commit beside it as it stands on disk. The right side is the file's own document, so a
 * change can be taken back or edited there; the left is read from Filament (GET /api/git/branch?side=head) as the viewer
 * steps to the file, never all at once.
 */
object FilamentDiff {
    /**
     * One file of the place: the place git reads it in, its path there, a rename's source, its whole path on this
     * computer, and whether its last commit holds none (a new file).
     */
    private data class File(val place: String, val path: String, val old: String?, val whole: Path, val added: Boolean)

    /**
     * Shows `files` from the page's call as one chain, at `at`; false where there is nothing to show or no server to read
     * the last commits from.
     */
    fun show(project: Project, running: FilamentServer.Running?, args: JsonObject, answer: FilamentHost.Answer) {
        val cwd = args.text("cwd")
        val files = args.get("files")?.takeIf { it.isJsonArray }?.asJsonArray?.mapNotNull { e -> e.takeIf { it.isJsonObject }?.asJsonObject?.let(::fileOf) }.orEmpty()
        if (running == null || cwd == null || files.isEmpty()) return answer.done(false)
        val at = (args.get("at")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0).coerceIn(0, files.size - 1)
        val producers = files.map { Producer(project, running, cwd, it) }
        // The files as they stand on disk now, read in off the UI thread and outside any read lock (an agent may have
        // written them since the IDE last looked); the viewer then finds each as it steps to it.
        ApplicationManager.getApplication().executeOnPooledThread {
            files.forEach { LocalFileSystem.getInstance().refreshAndFindFileByNioFile(it.whole) }
            ApplicationManager.getApplication().invokeLater({
                if (project.isDisposed) return@invokeLater answer.done(false)
                DiffManager.getInstance().showDiff(project, SimpleDiffRequestChain.fromProducers(producers, at), DiffDialogHints.DEFAULT)
                answer.done(true)
            }, ModalityState.nonModal())
        }
    }

    private fun fileOf(o: JsonObject): File? {
        val place = o.text("place") ?: return null
        val path = o.text("path") ?: return null
        val whole = FilamentHost.wholePath(o.text("whole")) ?: return null
        return File(place, path, o.text("old"), whole, o.get("added")?.takeIf { it.isJsonPrimitive }?.asBoolean == true)
    }

    /** One file's two sides, made as the viewer steps to it, off the IDE's UI thread. */
    private class Producer(val project: Project, val running: FilamentServer.Running, val cwd: String, val file: File) : DiffRequestProducer {
        override fun getName(): String = file.path

        override fun getContentType(): FileType = FileTypeManager.getInstance().getFileTypeByFileName(file.whole.fileName.toString())

        override fun process(context: UserDataHolder, indicator: ProgressIndicator): DiffRequest {
            val now = LocalFileSystem.getInstance().findFileByNioFile(file.whole)?.takeIf { !it.isDirectory }
            val head = if (file.added) null else FilamentServer.headSide(running, cwd, file.place, file.path, file.old)
                ?: throw DiffRequestProducerException("Filament did not answer for ${file.path} at its last commit")
            head?.error?.let { throw DiffRequestProducerException(it) }
            indicator.checkCanceled()
            val factory = DiffContentFactory.getInstance()
            val before: DiffContent = head?.bytes?.let { bytes ->
                try {
                    if (now != null) factory.createFromBytes(project, bytes, now) else factory.createFromBytes(project, bytes, contentType, file.whole.fileName.toString())
                } catch (e: java.io.IOException) {
                    throw DiffRequestProducerException("${file.path} at its last commit could not be read: ${e.message}")
                }
            } ?: factory.createEmpty()
            val after: DiffContent = now?.let { factory.create(project, it) } ?: factory.createEmpty()
            return SimpleDiffRequest(file.path, before, after, "Last commit", if (now == null) "Deleted" else "Now")
        }
    }
}
