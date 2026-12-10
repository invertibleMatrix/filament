package com.filamentdev.jetbrains

import com.intellij.ide.util.PropertiesComponent
import com.intellij.notification.NotificationAction
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.notification.BrowseNotificationAction
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.diagnostic.logger
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Usage statistics off for a Filament the plugin installs until the person answers in the IDE, as the Windows installer
 * asks before Filament ever starts (build/installer.nsh): the plugin leaves `telemetry-off` in a fresh data folder before
 * the install (src/services/telemetry.js INSTALL_NO, which Filament's first start makes its setting), then asks once
 * Filament is up; a yes turns `telemetry.enabled` on, the switch Settings › Data and privacy shows. A data folder a
 * Filament ran on before keeps its own setting, and nothing is asked.
 */
object FilamentConsent {
    private val LOG = logger<FilamentConsent>()

    /** The person is still to answer the question, for the Filament the plugin installed. */
    private const val ASK_KEY = "filament.telemetryAsk"

    /** The answer given in the setup panel, before Filament was up to take it: "yes" or "no". */
    private const val AHEAD_KEY = "filament.telemetryAhead"

    /** Whether the question waits for the person: the plugin's install kept statistics off, and nothing was answered. */
    fun waits(): Boolean = PropertiesComponent.getInstance().getBoolean(ASK_KEY, false) && PropertiesComponent.getInstance().getValue(AHEAD_KEY) == null

    /** The person's answer in the setup panel (FilamentView), taken by Filament as it comes up (`ask`). */
    fun answerAhead(yes: Boolean) = PropertiesComponent.getInstance().setValue(AHEAD_KEY, if (yes) "yes" else "no")

    /** Asked in this run of the IDE: a question closed unanswered is asked again at the next. */
    private val asked = AtomicBoolean(false)

    /** Before the plugin installs Filament: where no Filament ran on the data folder, statistics off until answered. */
    fun beforeInstall() {
        val dir = FilamentServer.dataDir()
        if (Files.exists(dir.resolve("config.json"))) return
        try {
            Files.createDirectories(dir)
            Files.writeString(dir.resolve("telemetry-off"), "The JetBrains plugin keeps usage statistics off until you answer its question.\n")
            PropertiesComponent.getInstance().setValue(ASK_KEY, true)
        } catch (e: Exception) {
            LOG.warn("Filament's usage statistics could not be kept off before its install", e)
        }
    }

    /** Once the Filament the plugin installed is up: the answer given in the setup panel, else the question. */
    fun ask(running: FilamentServer.Running) {
        if (!PropertiesComponent.getInstance().getBoolean(ASK_KEY, false) || asked.getAndSet(true)) return
        PropertiesComponent.getInstance().getValue(AHEAD_KEY)?.let { return answer(running, it == "yes") }
        ApplicationManager.getApplication().invokeLater({
            NotificationGroupManager.getInstance().getNotificationGroup("Filament")
                .createNotification(
                    "Send anonymous usage statistics?",
                    "Filament can send anonymous usage statistics to filamentdev.com, when it starts and once a day: its " +
                        "version, your system, and counts such as how many requests ran and which kinds of models and " +
                        "providers were used. Never your code, your chats, your keys, file names or anything you typed. " +
                        "Nothing is sent until you say yes, and Filament's Settings › Data and privacy changes it any time.",
                    NotificationType.INFORMATION,
                )
                .addAction(NotificationAction.createSimpleExpiring("Send") { answer(running, true) })
                .addAction(NotificationAction.createSimpleExpiring("Don't send") { answer(running, false) })
                .addAction(BrowseNotificationAction("What's sent", "https://filamentdev.com/telemetry"))
                .notify(null)
        }, ModalityState.nonModal())
    }

    /** The person's answer: a yes turns statistics on; a no leaves them off, as they are. Asked no more either way. */
    private fun answer(running: FilamentServer.Running, yes: Boolean) {
        ApplicationManager.getApplication().executeOnPooledThread {
            if (yes && !FilamentServer.setTelemetry(running, true)) {
                LOG.info("Filament did not take the yes to usage statistics: it is asked again at the IDE's next start")
                asked.set(false)
                return@executeOnPooledThread
            }
            PropertiesComponent.getInstance().unsetValue(ASK_KEY)
            PropertiesComponent.getInstance().unsetValue(AHEAD_KEY)
        }
    }
}
