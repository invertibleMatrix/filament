package com.filamentdev.jetbrains

import com.intellij.notification.Notification
import com.intellij.notification.NotificationAction
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ApplicationNamesInfo
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.project.ProjectManager
import com.intellij.util.concurrency.AppExecutorUtil
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * The IDE's page let press by the desktop app (src/services/ide-asks.js). While the app holds its key, a browser on this
 * computer answers no ask (src/http/guards.js `pressRefusal`) — the IDE's page among them, signed in as one while the
 * plugin's own Filament ran, before the app took it over. So the IDE asks the app, once for each server address and while
 * no ask is under way, and shows a number: the app's card offers three, and the person presses the one shown here —
 * what tells this IDE from any other program asking in its name. Let in, the page's sign-in presses — or, where the page
 * was still to pair, one page claims the code the app's Allow made (FilamentView `pairs`), and the others load again
 * once it has. Not now, or a number that was not this one, is asked again on the person's word alone.
 */
object FilamentAllow {
    private val LOG = logger<FilamentAllow>()

    /** What a page waiting to pair hears: the number to show while the app's answer is waited for, then the answer. */
    sealed interface Result {
        data class Showing(val match: Int) : Result
        data class Code(val pairing: FilamentServer.Pairing) : Result
        object Allowed : Result
        object Declined : Result
        data class Wrong(val match: Int) : Result
        object Gone : Result
    }

    /** The ask under way, the server it is of, and since when it is followed. */
    private class Under(val running: FilamentServer.Running, val ask: FilamentServer.Ask, val since: Long)

    /** A code no page claimed yet: the server it is of, and since when it is kept. */
    private class Spare(val code: Result.Code, val url: String, val since: Long)

    @Volatile private var under: Under? = null
    @Volatile private var polling: ScheduledFuture<*>? = null
    /** The server address whose ask the person turned away: asked of it no more by itself, but on their word. */
    @Volatile private var declinedAt: String? = null
    /** The pages waiting to pair on the app's answer (FilamentView `pairs`). */
    private val waiters = CopyOnWriteArrayList<(Result) -> Unit>()
    /** The pages that waited beside the one that claims the app's code: they load again once the IDE is signed in. */
    private val afterClaim = CopyOnWriteArrayList<(Result) -> Unit>()
    /** A code no page could claim yet: the next page of that server to wait takes it, while the code holds. */
    @Volatile private var spare: Spare? = null
    /** What the person is told while the app's answer is waited for: expired as it comes. */
    @Volatile private var told: Notification? = null
    /** The server last looked at as pages ride out its restart (`followed`), and the one being looked at now. */
    @Volatile private var looked: FilamentServer.Listening? = null
    @Volatile private var looking: FilamentServer.Listening? = null

    /** Whether an ask to the app is under way: the person was told where to answer it. */
    fun asking(): Boolean = under != null

    /** Whether the person turned away this IDE's ask to the Filament at `url`. */
    fun declined(url: String): Boolean = declinedAt == url

    /** The IDE as it names itself, the name the app's card says for a page still to pair. */
    private fun ideName(): String = ApplicationNamesInfo.getInstance().fullProductName

    /**
     * As a page loads (FilamentView): the pages that waited on another's claim load again once the IDE is signed in;
     * and where the app holds its key and the page's sign-in presses nothing, the app is asked — not again of a server
     * whose ask the person turned away. Whether the server answered. Blocking: off the UI thread.
     */
    fun check(running: FilamentServer.Running): Boolean {
        val asks = under == null && declinedAt != running.url
        if (!asks && afterClaim.isEmpty()) return true
        val s = FilamentServer.standing(running) ?: return false
        if (s.signedIn) afterClaim.toList().also { afterClaim.removeAll(it) }.forEach { runCatching { it(Result.Allowed) } }
        if (asks && s.held && s.signedIn && !s.presses) ask(running)
        return true
    }

    /**
     * A new server under the pages — the app's, which took the plugin's over at the same address —: its press looked at
     * (`check`), once it has answered.
     */
    fun followed(listening: FilamentServer.Listening) {
        if (looked == listening || looking == listening) return
        looking = listening
        ApplicationManager.getApplication().executeOnPooledThread {
            try {
                val r = FilamentServer.find()?.takeIf { it.listening == listening }
                if (r != null && check(r)) looked = listening
            } finally {
                looking = null
            }
        }
    }

    /**
     * Asks the app, where no ask to this server is under way; `then`, a page waiting to pair, hears the number to show and
     * the answer — at once, where a code no page claimed yet waits for one. A page whose sign-in presses already, or a
     * server no app holds, is told Allowed at once. Blocking: off the UI thread.
     */
    @Synchronized
    fun ask(running: FilamentServer.Running, then: ((Result) -> Unit)? = null) {
        if (then != null) {
            val s = spare
            spare = null
            if (s != null && s.url == running.url && System.nanoTime() - s.since < TimeUnit.MINUTES.toNanos(CODE_MINUTES)) {
                then(s.code)
                return
            }
            waiters.add(then)
        }
        val u = under
        if (u != null && u.running.url == running.url) {
            then?.invoke(Result.Showing(u.ask.match))
            return
        }
        if (u != null) settle(u, Result.Gone)
        when (val a = FilamentServer.askApp(running, ideName())) {
            is FilamentServer.Asked.Made -> {
                val made = Under(running, a.ask, System.nanoTime())
                under = made
                LOG.info("Asked the Filament app to let this IDE's page answer asks")
                tell(made)
                waiters.forEach { runCatching { it(Result.Showing(a.ask.match)) } }
                polling?.cancel(false)
                polling = AppExecutorUtil.getAppScheduledExecutorService().scheduleWithFixedDelay({ poll() }, POLL_SECONDS, POLL_SECONDS, TimeUnit.SECONDS)
            }
            FilamentServer.Asked.Needless -> hand(running.url, Result.Allowed)
            FilamentServer.Asked.Failed -> hand(running.url, Result.Gone)
        }
    }

    /** The app's answer looked for; an ask followed past its life is let go. */
    private fun poll() {
        val u = under ?: return stop()
        if (System.nanoTime() - u.since > TimeUnit.MINUTES.toNanos(ASK_MINUTES)) return settle(u, Result.Gone)
        val answer = FilamentServer.answerOf(u.running, u.ask) ?: return
        when (answer.state) {
            "waiting" -> {}
            "allowed" -> settle(u, answer.pairing?.let { Result.Code(it) } ?: Result.Allowed)
            "declined" -> settle(u, Result.Declined)
            "wrong" -> settle(u, Result.Wrong(u.ask.match))
            else -> settle(u, Result.Gone)
        }
    }

    @Synchronized
    private fun settle(u: Under, result: Result) {
        if (under !== u) return
        under = null
        stop()
        told?.expire()
        told = null
        LOG.info("The Filament app's answer: ${result::class.simpleName}")
        val url = u.running.url
        when (result) {
            Result.Declined, is Result.Wrong -> declinedAt = url
            Result.Allowed, is Result.Code -> if (declinedAt == url) declinedAt = null
            else -> {}
        }
        // A page waiting to pair says the answer itself; a signed-in one has only this.
        val pagesSay = waiters.isNotEmpty()
        hand(url, result)
        when (result) {
            // The writes that waited for a press go now (FilamentIdeTools), for each project open.
            Result.Allowed, is Result.Code -> ApplicationManager.getApplication().executeOnPooledThread {
                ProjectManager.getInstance().openProjects.forEach { if (!it.isDisposed) FilamentIdeTools.sync(it, u.running) }
            }
            Result.Declined, is Result.Wrong -> if (!pagesSay) turnedAway(result)
            else -> {}
        }
    }

    /**
     * Each page waiting to pair hears the answer, once. A code is one page's to claim: the first's, the others loading
     * again once the IDE is signed in (`check`) — or in a minute, should no claim come —, as each page's sign-in is the
     * IDE's. One no page waits for is kept for the next (`spare`).
     */
    private fun hand(url: String, result: Result) {
        val now = waiters.toList()
        waiters.removeAll(now)
        if (result !is Result.Code) {
            now.forEach { runCatching { it(result) } }
            return
        }
        val first = now.firstOrNull()
        if (first == null) {
            spare = Spare(result, url, System.nanoTime())
            return
        }
        val rest = now.drop(1)
        if (rest.isNotEmpty()) {
            afterClaim.addAll(rest)
            AppExecutorUtil.getAppScheduledExecutorService().schedule({
                rest.filter { afterClaim.remove(it) }.forEach { runCatching { it(Result.Allowed) } }
            }, CLAIM_SECONDS, TimeUnit.SECONDS)
        }
        runCatching { first(result) }
    }

    /** A code of the server at `url` a page was handed and could not claim, as it went: the next page's. */
    @Synchronized
    fun handOn(url: String, code: Result.Code) {
        val next = afterClaim.firstOrNull()
        if (next != null && afterClaim.remove(next)) runCatching { next(code) } else spare = Spare(code, url, System.nanoTime())
    }

    private fun stop() {
        polling?.cancel(false)
        polling = null
    }

    /** A page that waited to pair is gone, or would rather type a code: it hears nothing more. */
    fun forget(waiter: (Result) -> Unit) {
        waiters.remove(waiter)
        afterClaim.remove(waiter)
    }

    /** Where to look and what to press, while the app's answer is waited for: told only while that ask is under way. */
    private fun tell(u: Under) {
        val ide = ApplicationNamesInfo.getInstance().productName
        ApplicationManager.getApplication().invokeLater({
            if (under !== u) return@invokeLater
            told?.expire()
            told = NotificationGroupManager.getInstance().getNotificationGroup("Filament")
                .createNotification(
                    "Allow $ide in the Filament app: press ${u.ask.match}",
                    "Filament runs in its desktop app now. To answer Filament's asks from $ide, press ${u.ask.match} on the card the app shows.",
                    NotificationType.INFORMATION,
                )
                .apply { if (FilamentServer.appOpener() != null) addAction(NotificationAction.createSimple("Open the Filament app") { FilamentServer.openApp() }) }
                .also { it.notify(null) }
        }, ModalityState.any())
    }

    /** Not now, or a number that was not this IDE's, said in the app: asked again on the person's word. */
    private fun turnedAway(result: Result) {
        val ide = ApplicationNamesInfo.getInstance().productName
        val why = if (result is Result.Wrong) "The number pressed in the Filament app wasn't ${result.match}, so $ide wasn't let in." else "The Filament app said Not now."
        ApplicationManager.getApplication().invokeLater({
            NotificationGroupManager.getInstance().getNotificationGroup("Filament")
                .createNotification("$ide doesn't answer Filament's asks", "$why Answer asks in the app, or ask again for a new number.", NotificationType.INFORMATION)
                .addAction(NotificationAction.createSimpleExpiring("Ask again") {
                    ApplicationManager.getApplication().executeOnPooledThread {
                        declinedAt = null
                        FilamentServer.find()?.let { check(it) }
                    }
                })
                .notify(null)
        }, ModalityState.nonModal())
    }

    /** How often the app's answer is looked for. */
    private const val POLL_SECONDS = 2L
    /** How long an ask is followed: as long as the app keeps it (src/services/ide-asks.js IDE_ASK_MS). */
    private const val ASK_MINUTES = 10L
    /** How long a code holds (src/services/devices.js CODE_TTL_MS). */
    private const val CODE_MINUTES = 5L
    /** How long the pages beside a claim wait for it before they load again anyway. */
    private const val CLAIM_SECONDS = 60L
}
