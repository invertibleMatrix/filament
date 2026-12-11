# Module map: jetbrains

The [architecture](../ARCHITECTURE.md) explains the layers; each row below says what one file is and does.

The JetBrains plugin is Kotlin, built with the IntelliJ Platform Gradle Plugin (`jetbrains/build.gradle.kts`; IDEs from
build 263, `gradle.properties` `sinceBuild`), with an optional content module, `terminal` (a Gradle project of its own,
packaged into the plugin's `lib/modules`), for what the IDE offers plugins from content modules alone. It runs no
Filament of its own: it shows the one running on this computer
(listening.json in its data folder) in JCEF, Filament's own page with the IDE's profile in its address
(`src/ui/harness/lib/host-profile.js`), and answers the page's calls through `window.filamentHost`. Nothing under `src/`
imports it; it reads from Filament the admin API alone, with the owner key and, where a press may be asked, its page's
sign-in. `./gradlew buildPlugin verifyPluginStructure verifyPlugin` checks it; `.github/workflows/jetbrains.yml` runs the
Plugin Verifier for each IDE and, run with **publish**, signs it and uploads it to JetBrains Marketplace
([releasing](../releasing.md), section 10).

## Kotlin sources

| File | What it is |
| ---- | ---------- |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentServer.kt` | The Filament on this computer: `dataDir`, `listening`, `find`; the server build (`serverBase`, `serverVersion`, `serverCommand`), the app (`appPath`, `appStarter`, `openApp`), `start` (the plugin's build as supervisor plugin), `supervisor`, `stopIfIdle`, `setTelemetry`; `pageBase`; projects, connectors, pairing and the page's press; `headSide`. Owner-key calls. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentView.kt` | One Filament page: `connect` brings Filament up (FilamentSetup), each step said in place (`SetupPanel`: installer lines, statistics question), then JCEF. Handlers: links out (browser, `jetbrains://` files), popups into tabs, pairing (the app's number waited for: `waitForApp`), downloads in the save dialog, the bridge and the IDE's look on each load; follows listening.json to a server that started or moved; `compose`. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentSetup.kt` | Filament brought up for every page, one at a time (`bringUp` → `Step`): found and judged against `NEEDS`; else the app or the server build started; else the build installed with the carried installer (resources `installer/`). The plugin's own build watched and started again as it ends, updated (`filament update`, restarted once idle), handed to the app, removed once the app runs it. `prepare` at startup. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentStartup.kt` | The project-open activity: `FilamentSetup.prepare`, once an IDE run. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentConsent.kt` | Usage statistics off until the IDE's question is answered: `beforeInstall` leaves `telemetry-off` in a fresh data folder (src/services/telemetry.js INSTALL_NO); answered in the setup panel ahead (`answerAhead`) or by `ask`'s notice once Filament is up; a yes sets `telemetry.enabled` (`FilamentServer.setTelemetry`). |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentHost.kt` | The IDE as the page's host: its profile in the address (`address`, `provides`), its look (`look`, `sendLook`), the bridge's script and its calls — `openFile`, `showDiff`, `openTerminal`, `refresh`, `label` (Local History), `attention` (the tool window's badge) —, words for the box (`sendCompose`) and the documents saved as the page takes the focus. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentToolWindow.kt` | The Filament tool window (a narrow page on the project's folder, `#/new/<folder>`), its badge while something needs the person (`attention`), hidden while the full page comes forward (`hide`) — and shown while it is in front, the full page focused instead (`FilamentToolWindowListener`) —, and its actions: Open Full View, Reload, and the ⋮'s IDE tools, off-screen and development switches. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentTabs.kt` | The full page in an editor tab (`FilamentFile`, `FilamentEditorProvider`): one tab for the harness, moved to the chat asked for; its icon. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentDiff.kt` | Changes' diff in the IDE's diff viewer: each file's last commit (FilamentServer `headSide`) beside the disk, stepping through the files the page sends. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentTerminal.kt` | The extension point (`com.filamentdev.filament.terminal`) for a shell in the IDE's Terminal at the folder the page names; `here` gives the `terminal` module's, or null where it did not load (`FilamentHost.terminalHere`). |
| `jetbrains/terminal/src/main/kotlin/com/filamentdev/jetbrains/terminal/IdeTerminal.kt` | The `terminal` content module (`filament-jetbrains.terminal.xml`, loaded only with the Terminal's `intellij.terminal.frontend`): `FilamentTerminal` through the Terminal's tabs manager, a tab in the terminal the person chose, focused; false where this IDE's experimental tab API differs. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentIdeTools.kt` | The IDE's MCP server as a steady connector of its project's folder (`sync`), its duplicates of the agents' own tools off (`TOOLS_OFF`); the person asked once, the choice changed in the ⋮; what it wrote kept per folder, so the person's own edits stand; a refused press asks the app (FilamentAllow), said here once where it said Not now. |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentAllow.kt` | The IDE's page let press by the desktop app (`src/services/ide-asks.js`): `check` as a page loads, `followed` under the app's takeover; `ask` shows the number to press (pages, a notification), followed every 2 s; a code to one waiting page (kept for the next where none), the rest loading once signed in; Not now or a wrong number asked again on the person's word (`declined`). |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/IdeMcpServer.kt` | The IDE's MCP server as its settings say (on, its port): the mcpserver plugin's public settings alone (optional: `filament-mcp.xml`). |
| `jetbrains/src/main/kotlin/com/filamentdev/jetbrains/FilamentEditorActions.kt` | The editor's right-click Ask Filament (the selection with its file and lines) and Fix with Filament (the caret line's errors and warnings), into the tool window's message box (`FilamentCompose`). |
