package com.filamentdev.jetbrains

import com.intellij.ide.util.PropertiesComponent
import com.intellij.openapi.Disposable
import com.intellij.openapi.components.Service
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.application.PathManager
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.ProgressManager
import com.intellij.openapi.progress.Task
import com.intellij.openapi.util.SystemInfo
import com.intellij.openapi.util.io.NioFiles
import com.intellij.util.concurrency.AppExecutorUtil
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Filament brought up for the IDE's pages, with nothing for the person to do (the owner's of 12-11: "they just download
 * the plugin and rest is handled behind the scene"): the Filament that runs, where its page works in the IDE; else the
 * installed one started — the desktop app where it is installed, else the server build —; else the server build
 * installed with the installer the plugin carries (SHA-512 checked against its release, no administrator, the PATH left
 * as it is) and started. The server build the plugin starts is the plugin's own (FILAMENT_SUPERVISOR=plugin): started
 * again whenever it ends while the IDE runs, updated when a newer release is out and restarted on it once no turn runs,
 * and given up for the desktop app once that is installed — the app takes it over (desktop/lib/takeover.js), and the
 * plugin removes the build it installed. One bring-up at a time for every window; each page hears its steps.
 */
object FilamentSetup {
    private val LOG = logger<FilamentSetup>()

    /** The oldest Filament whose page works inside an IDE: the release that brought the plugin's side of it. */
    const val NEEDS = "0.9.92"

    /** A bring-up's steps, as the pages show them. */
    sealed interface Step {
        /** Under way, in words, with what the work says now where it says something (an installer's line). */
        data class Doing(val words: String, val detail: String? = null) : Step
        /** Filament runs, and its page works here. */
        data class Up(val running: FilamentServer.Running) : Step
        /** Filament runs, older than its page here needs: the desktop app's (`app`, which updates itself), or another's. */
        data class Old(val running: FilamentServer.Running, val app: Boolean) : Step
        /** Not brought up, in words: Try again brings it up anew. */
        data class Failed(val words: String) : Step
    }

    private val hearing = CopyOnWriteArrayList<(Step) -> Unit>()
    private val busy = AtomicBoolean(false)
    /** The last step said, told at once to a page that asks while a bring-up runs. */
    @Volatile private var said: Step? = null

    /** The server build the plugin installed: its folder, so it is removed once the app runs Filament, and only it. */
    private const val INSTALLED_KEY = "filament.serverInstalled"

    /** The version the server build ran before `filament update` moved it on: said once the newer one runs. */
    @Volatile private var updatedFrom: String? = null

    /**
     * Filament brought up as this object says, `hear` told each step to the last — told the step under way at once where
     * a bring-up runs already, and its end with the others'. A hearer never blocks: a step that is no page only queues
     * its panel, and a page opens on a thread of its own (FilamentView `connect`).
     */
    @Synchronized
    fun bringUp(hear: ((Step) -> Unit)? = null) {
        if (hear != null) {
            // A page asked (opened, Try again): a server build that kept stopping is started again on its word.
            quickEnds.set(0)
            hearing.add(hear)
        }
        if (!busy.compareAndSet(false, true)) {
            // In order, under the lock: the end, which takes it too, comes after.
            val s = said
            if (s != null && hear != null) runCatching { hear(s) }
            return
        }
        said = null
        ApplicationManager.getApplication().executeOnPooledThread {
            try {
                begin()
            } catch (e: Exception) {
                LOG.warn("Filament could not be brought up", e)
                end(Step.Failed("Filament could not be brought up: ${e.message}"))
            }
        }
    }

    private fun begin() {
        if (FilamentServer.development) {
            return end(FilamentServer.find()?.let { Step.Up(it) } ?: Step.Failed("The development Filament isn't running: start it from its checkout."))
        }
        val running = FilamentServer.find()
            ?: return work(if (FilamentServer.starter() != null) "Starting Filament" else "Installing Filament") { startOrInstall(it) }
        val supervisor = FilamentServer.supervisor(running)
        if (!older(running.version, NEEDS)) return end(up(running, supervisor))
        if (ours(supervisor)) return work("Updating Filament") { updateNow(running, it) }
        end(Step.Old(running, supervisor == "desktop"))
    }

    /** A step under way, told to the pages. */
    private fun say(step: Step) {
        said = step
        hearing.forEach { runCatching { it(step) } }
    }

    /**
     * The bring-up's end, told to the pages that heard it, which hear no more of it: the next asks anew. Told past the
     * lock, so a page asking meanwhile (on the UI thread) never waits on another's.
     */
    private fun end(step: Step) {
        val now = synchronized(this) {
            said = step
            hearing.toList().also {
                hearing.removeAll(it)
                busy.set(false)
            }
        }
        now.forEach { runCatching { it(step) } }
    }

    /**
     * Work that takes a while, in the IDE's background tasks with its progress and Cancel; its end the bring-up's, told
     * from a pooled thread as every step is (a page opens with requests of its own).
     */
    private fun work(title: String, job: (ProgressIndicator) -> Step) {
        ApplicationManager.getApplication().invokeLater({
            ProgressManager.getInstance().run(object : Task.Backgroundable(null, title, true) {
                private var step: Step = Step.Failed("$title was cancelled.")

                override fun run(indicator: ProgressIndicator) {
                    indicator.isIndeterminate = true
                    step = job(indicator)
                }

                override fun onThrowable(error: Throwable) {
                    LOG.warn("$title failed", error)
                    step = Step.Failed("$title failed: ${error.message}")
                }

                override fun onFinished() {
                    val last = step
                    ApplicationManager.getApplication().executeOnPooledThread { end(last) }
                }
            })
        }, ModalityState.any())
    }

    /** Filament that runs and whose page works here: the plugin's own server build watched, the one given up removed. */
    private fun up(running: FilamentServer.Running, supervisor: String?): Step {
        if (supervisor == "plugin") {
            watch(running)
            updatedFrom?.takeIf { it != running.version }?.let { from ->
                updatedFrom = null
                tell("Filament is now ${running.version}", "Filament updated from $from, once no turn ran on it.")
            }
        }
        if (supervisor == "desktop") removeBuild()
        FilamentConsent.ask(running)
        return Step.Up(running)
    }

    /** Starts the installed Filament, installing the server build first where none is; then as `begin` judges it. */
    private fun startOrInstall(indicator: ProgressIndicator): Step {
        if (FilamentServer.starter() == null) install(indicator)?.let { return Step.Failed(it) }
        return startAndWait(indicator)
    }

    /** Starts the installed Filament, and waits up to two minutes for it to answer (a first start can take one). */
    private fun startAndWait(indicator: ProgressIndicator): Step {
        say(Step.Doing("Starting Filament…"))
        indicator.text = "Starting Filament"
        val build = FilamentServer.appStarter() == null
        val process = FilamentServer.start()
            ?: return Step.Failed("Filament could not be started: ${FilamentServer.startLog.fileName} in the IDE's log folder says why.")
        val until = System.nanoTime() + TimeUnit.MINUTES.toNanos(2)
        while (System.nanoTime() < until) {
            if (indicator.isCanceled) return Step.Failed("Filament's start was cancelled.")
            FilamentServer.find()?.let { running ->
                val supervisor = FilamentServer.supervisor(running)
                if (!older(running.version, NEEDS)) return up(running, supervisor)
                if (ours(supervisor)) return updateNow(running, indicator)
                return Step.Old(running, supervisor == "desktop")
            }
            // The server build ended as it started: its own last words say why. (The app's launcher ends at once.)
            if (build && !process.isAlive && process.exitValue() != 0) {
                return Step.Failed("Filament stopped as it started: ${lastLine(FilamentServer.startLog) ?: "${FilamentServer.startLog.fileName} in the IDE's log folder says why."}")
            }
            Thread.sleep(1000)
        }
        return Step.Failed("Filament didn't answer within two minutes of its start: ${FilamentServer.startLog.fileName} in the IDE's log folder says why.")
    }

    /**
     * Installs the server build with the installer the plugin carries (install.ps1 on Windows, install.sh elsewhere), as
     * its release's own one-command install does, the PATH left as it is. Null where it is installed; else why not, in
     * the installer's own last words (an Intel Mac, no network, a check that failed).
     */
    private fun install(indicator: ProgressIndicator): String? {
        // First, so the panel saying the install asks its question of usage statistics from the start.
        FilamentConsent.beforeInstall()
        val words = "Installing Filament… It downloads once, and runs behind your IDE from then on."
        say(Step.Doing(words))
        indicator.text = "Installing Filament"
        val name = if (SystemInfo.isWindows) "install.ps1" else "install.sh"
        val dir = Files.createTempDirectory("filament-install")
        try {
            val script = dir.resolve(name)
            val carried = FilamentSetup::class.java.getResourceAsStream("/installer/$name") ?: return "This plugin carries no installer for this system."
            carried.use { Files.copy(it, script) }
            val command = if (SystemInfo.isWindows) listOf("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script.toString())
            else listOf("sh", script.toString())
            val log = Path.of(PathManager.getLogPath(), "filament-install.log")
            Files.createDirectories(log.parent)
            val vars = FilamentServer.environment() + ("FILAMENT_NO_MODIFY_PATH" to "1")
            val process = ProcessBuilder(command).redirectErrorStream(true).apply { environment().run { clear(); putAll(vars) } }.start()
            val lines = ArrayDeque<String>()
            val reader = Thread {
                process.inputStream.bufferedReader().forEachLine { line ->
                    runCatching { Files.writeString(log, line + "\n", StandardOpenOption.CREATE, StandardOpenOption.APPEND) }
                    synchronized(lines) {
                        lines.addLast(line)
                        if (lines.size > 20) lines.removeFirst()
                    }
                    if (line.isNotBlank()) {
                        indicator.text2 = line.trim().take(120)
                        say(Step.Doing(words, line.trim()))
                    }
                }
            }.apply { isDaemon = true; start() }
            while (!process.waitFor(500, TimeUnit.MILLISECONDS)) {
                if (indicator.isCanceled) {
                    process.descendants().forEach { it.destroy() }
                    process.destroy()
                    return "Filament's install was cancelled: nothing runs yet. Try again to install it."
                }
            }
            reader.join(2000)
            if (process.exitValue() == 0 && FilamentServer.serverLauncher() != null) {
                PropertiesComponent.getInstance().setValue(INSTALLED_KEY, FilamentServer.serverBase().toString())
                installedVersion()
                LOG.info("Installed Filament's server build ${FilamentServer.serverVersion()} at ${FilamentServer.serverBase()}")
                return null
            }
            val last = synchronized(lines) { lines.lastOrNull { it.isNotBlank() }?.trim() }
            return last ?: "Filament's installer stopped (exit ${process.exitValue()}): filament-install.log in the IDE's log folder says why."
        } finally {
            runCatching { NioFiles.deleteRecursively(dir) }
        }
    }

    /** Whether a Filament that runs is the plugin's own to update or hand over: its server build, or the app in its place. */
    private fun ours(supervisor: String?): Boolean =
        supervisor == "plugin" && (FilamentServer.serverLauncher() != null || FilamentServer.appPath() != null)

    /**
     * The plugin's server build, older than its page here needs: updated (`filament update`) and restarted on the new
     * version once no turn runs on it — or, where the desktop app is installed, ended so for the app, which updates
     * itself, to run Filament in its place.
     */
    private fun updateNow(running: FilamentServer.Running, indicator: ProgressIndicator): Step {
        val app = FilamentServer.appPath() != null
        if (!app) {
            say(Step.Doing("Updating Filament ${running.version} to the newest release…"))
            indicator.text = "Updating Filament"
            runUpdate()?.let { return Step.Failed(it) }
            val now = FilamentServer.serverVersion() ?: return Step.Failed("Filament's update left no version installed: try again.")
            if (older(now, NEEDS)) return Step.Failed("Filament $now is the newest out, and its page in the IDE needs $NEEDS or newer.")
            updatedFrom = running.version
        }
        say(Step.Doing(if (app) "The Filament app runs Filament once no turn runs on ${running.version}…" else "Filament ${FilamentServer.serverVersion()} is installed: it restarts on it once no turn runs on ${running.version}…"))
        while (!stoppedOnceIdle(running)) {
            if (indicator.isCanceled) return Step.Failed("Filament ${running.version} goes on: it is replaced once no turn runs on it. Try again then.")
            Thread.sleep(10_000)
        }
        gone(running)
        return startAndWait(indicator)
    }

    /**
     * Whether `running` is stopping or gone: asked to stop once idle, and where it does not answer, looked for — a server
     * that ended meanwhile, or another in its place (the app's, which took it over), is never asked again.
     */
    private fun stoppedOnceIdle(running: FilamentServer.Running): Boolean = when (FilamentServer.stopIfIdle(running)) {
        FilamentServer.Stop.STOPPING -> true
        FilamentServer.Stop.BUSY -> false
        FilamentServer.Stop.NO_ANSWER -> FilamentServer.find()?.listening != running.listening
    }

    /** `filament update` on the server build: null where it went, else its last words. Blocking, up to 15 minutes. */
    private fun runUpdate(): String? {
        val command = FilamentServer.serverCommand("update") ?: return "Filament's server build isn't installed."
        val log = Path.of(PathManager.getLogPath(), "filament-install.log")
        return try {
            Files.createDirectories(log.parent)
            val process = ProcessBuilder(command).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(log.toFile())).start()
            if (!process.waitFor(15, TimeUnit.MINUTES)) {
                process.descendants().forEach { it.destroy() }
                process.destroy()
                return "Filament's update took over 15 minutes, and was stopped."
            }
            if (process.exitValue() != 0) return lastLine(log) ?: "Filament's update failed: filament-install.log in the IDE's log folder says why."
            if (PropertiesComponent.getInstance().getValue(INSTALLED_KEY) != null) installedVersion()
            null
        } catch (e: Exception) {
            "Filament's update could not run: ${e.message}"
        }
    }

    /** Waits up to half a minute for the process `running` names to end. */
    private fun gone(running: FilamentServer.Running) {
        val pid = running.listening.pid ?: return Thread.sleep(3000)
        ProcessHandle.of(pid).ifPresent { runCatching { it.onExit().get(30, TimeUnit.SECONDS) } }
    }

    /** The plugin's server builds watched to their end, by process, each with when it was first seen up. */
    private val watched = ConcurrentHashMap<Long, Long>()

    /** The plugin's server builds that ended within a minute of coming up, one after another: three, and none starts again by itself. */
    private val quickEnds = AtomicInteger(0)

    /**
     * The plugin's own server build, started again as it ends while the IDE runs — an update's restart, a crash, a
     * restart asked for elsewhere. Where the desktop app is installed, the app is waited for first: it ends the plugin's
     * to take it over, and starts its own (desktop/lib/takeover.js).
     */
    private fun watch(running: FilamentServer.Running) {
        val pid = running.listening.pid ?: return
        if (watched.putIfAbsent(pid, System.nanoTime()) != null) return
        ProcessHandle.of(pid).ifPresentOrElse({ handle ->
            handle.onExit().thenRun {
                val since = watched.remove(pid) ?: return@thenRun
                if (unloaded.get() || ApplicationManager.getApplication().isDisposed) return@thenRun
                val quick = System.nanoTime() - since < TimeUnit.MINUTES.toNanos(1)
                if (!quick) quickEnds.set(0)
                else if (quickEnds.incrementAndGet() >= 3) {
                    LOG.warn("Filament ended within a minute of its start three times running: not started again until a page asks")
                    return@thenRun tell("Filament keeps stopping", "Filament ended soon after it started, three times: ${FilamentServer.startLog.fileName} in the IDE's log folder says why. Open Filament to start it again.")
                }
                val wait = if (FilamentServer.appPath() != null) APP_TAKES_OVER_SECONDS else 3L
                AppExecutorUtil.getAppScheduledExecutorService().schedule({ again(wait) }, 3, TimeUnit.SECONDS)
            }
        }, { watched.remove(pid) })
    }

    /** After the plugin's server build ended: brought up again, once another has had `seconds` to answer in its place. */
    private fun again(seconds: Long) {
        val until = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds)
        while (System.nanoTime() < until && FilamentServer.find() == null && !unloaded.get()) Thread.sleep(1000)
        if (!unloaded.get() && !ApplicationManager.getApplication().isDisposed) bringUp()
    }

    /** The versions of the server build the plugin installed (or updated to), by their folders' names under its base. */
    private const val VERSIONS_KEY = "filament.serverVersions"

    private fun versions(): Set<String> = PropertiesComponent.getInstance().getValue(VERSIONS_KEY)?.split(',')?.filter { it.isNotBlank() }?.toSet() ?: emptySet()

    /** The version `current` points at now, kept as one the plugin installed. */
    private fun installedVersion() {
        val v = runCatching { FilamentServer.serverBase().resolve("current").toRealPath().fileName.toString() }.getOrNull() ?: return
        PropertiesComponent.getInstance().setValue(VERSIONS_KEY, (versions() + v).joinToString(","))
    }

    /**
     * The server build the plugin installed, removed once the desktop app runs Filament in its place: the app updates
     * itself, and the build would only lie there. Only what the plugin put there goes — the version folders it installed
     * (each a server build's, by its build-info.json), then `current` and install.sh's ~/.local/bin/filament where they
     * pointed into them —, never the folder itself, which on Windows is the app's too (%LOCALAPPDATA%\Filament\helpers).
     * A build the person installed there since (`current` at a version the plugin did not install) is theirs: left whole.
     */
    private fun removeBuild() {
        val props = PropertiesComponent.getInstance()
        val base = props.getValue(INSTALLED_KEY)?.let { Path.of(it) } ?: return
        val forget = { props.unsetValue(INSTALLED_KEY); props.unsetValue(VERSIONS_KEY) }
        if (base != FilamentServer.serverBase()) return forget()
        val ours = versions()
        val current = base.resolve("current")
        val pointed = runCatching { current.toRealPath().fileName.toString() }.getOrNull()
        if (pointed != null && pointed !in ours) {
            LOG.info("The server build at $base is $pointed now, which the plugin did not install: left as it is")
            return forget()
        }
        try {
            for (v in ours) base.resolve(v).takeIf { Files.isRegularFile(it.resolve("build-info.json")) }?.let { NioFiles.deleteRecursively(it) }
            // Each pointed into what went: dangling now, gone without reaching anything.
            if (pointed != null || Files.isSymbolicLink(current)) Files.deleteIfExists(current)
            if (!SystemInfo.isWindows) {
                val bin = Path.of(System.getProperty("user.home"), ".local", "bin", "filament")
                if (Files.isSymbolicLink(bin) && Files.readSymbolicLink(bin).startsWith(base)) Files.delete(bin)
            }
            forget()
            LOG.info("Removed the server build the plugin installed at $base (${ours.joinToString()}): the Filament app runs Filament now")
        } catch (e: Exception) {
            LOG.info("The server build at $base could not be removed yet: ${e.message}")
        }
    }

    private val prepared = AtomicBoolean(false)
    /** The plugin unloaded without the IDE's restart (FilamentSetupLife): nothing of this copy starts or updates Filament any more. */
    private val unloaded = AtomicBoolean(false)
    @Volatile private var looking: ScheduledFuture<*>? = null

    /** The plugin unloaded: its look for updates stopped, and its watchers start nothing. */
    fun unload() {
        unloaded.set(true)
        looking?.cancel(false)
    }

    /**
     * As the IDE opens its first project: the server build installed or started where the desktop app is not installed
     * (so Filament is ready before its window opens), and the look for a newer release scheduled. An installed app is
     * started only as a Filament page opens: the person's own program, quit maybe on purpose.
     */
    fun prepare() {
        if (FilamentServer.development || !prepared.compareAndSet(false, true)) return
        ApplicationManager.getApplication().getService(FilamentSetupLife::class.java)
        looking = AppExecutorUtil.getAppScheduledExecutorService().scheduleWithFixedDelay({ lookForUpdate() }, UPDATE_FIRST_MINUTES, UPDATE_EVERY_MINUTES, TimeUnit.MINUTES)
        ApplicationManager.getApplication().executeOnPooledThread {
            if (FilamentServer.find() != null || FilamentServer.appPath() == null) bringUp()
        }
    }

    /**
     * The plugin's server build, updated as a newer release comes out: `filament update` installs it beside, and the
     * one that runs is asked each minute to stop once no turn runs — `watch` starts the new one as it ends.
     */
    private fun lookForUpdate() {
        try {
            val running = FilamentServer.find() ?: return
            // Where the app is installed, it takes the build over as it starts, and updates itself.
            if (FilamentServer.supervisor(running) != "plugin" || FilamentServer.serverLauncher() == null || FilamentServer.appPath() != null) return
            runUpdate()?.let { return LOG.info("Filament's update: $it") }
            val now = FilamentServer.serverVersion() ?: return
            if (!older(running.version, now)) return
            updatedFrom = running.version
            LOG.info("Filament $now is installed: ${running.version} restarts on it once no turn runs")
            while (!stoppedOnceIdle(running)) {
                if (unloaded.get() || ApplicationManager.getApplication().isDisposed) return
                Thread.sleep(60_000)
            }
        } catch (e: Exception) {
            LOG.info("Filament's look for an update failed: ${e.message}")
        }
    }

    /** A note in the IDE's notifications, on no project. */
    private fun tell(title: String, words: String) {
        ApplicationManager.getApplication().invokeLater({
            NotificationGroupManager.getInstance().getNotificationGroup("Filament").createNotification(title, words, NotificationType.INFORMATION).notify(null)
        }, ModalityState.nonModal())
    }

    /** The last line a log holds that says something, or null. */
    private fun lastLine(log: Path): String? = runCatching { Files.readAllLines(log).lastOrNull { it.isNotBlank() }?.trim() }.getOrNull()

    /**
     * Whether version `a` comes before `b`, by their dotted numbers (a pre-release's tag after `-` left out). An unknown
     * version is never older: a Filament that names none is not refused for it.
     */
    fun older(a: String, b: String): Boolean {
        val x = a.substringBefore('-').split('.').map { it.toIntOrNull() ?: return false }
        val y = b.substringBefore('-').split('.').map { it.toIntOrNull() ?: return false }
        for (i in 0 until maxOf(x.size, y.size)) {
            val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
            if (d != 0) return d < 0
        }
        return false
    }

    /** How long the desktop app is given to take the plugin's server build over before the plugin starts one again. */
    private const val APP_TAKES_OVER_SECONDS = 60L
    /** When, after the IDE opens, the first look for a newer server build goes; then how often. */
    private const val UPDATE_FIRST_MINUTES = 10L
    private const val UPDATE_EVERY_MINUTES = 6 * 60L
}

/** The plugin's life in the IDE: disposed as the plugin unloads (an update without a restart), which stops FilamentSetup's work. */
@Service(Service.Level.APP)
class FilamentSetupLife : Disposable {
    override fun dispose() = FilamentSetup.unload()
}
