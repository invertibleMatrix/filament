// @ts-check
// HTTP server: model endpoints (/v1/messages, /v1/chat/completions), admin API (/api/*) and the UI.
// First, before any module that may start a program: on Windows a bare name is the PATH's, never a project folder's.
import "./adapters/tools/own-programs.js";
import { removeTree } from "./files/remove-tree.js";
import http from "node:http";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appDataDir, createConfigStore, hostAndPort, isCheckout, selfAddress } from "./services/config/store.js";
import { removeListening, writeListening } from "./cli/listening.js";
import { createSelfUpdate } from "./cli/update.js";
import { contextWindowForModel, findUpstream, aggregateModels, autoWireApi, wireApiKey } from "./core/routing.js";
import { wireOwnVersion } from "./core/headers.js";
import { priceCard } from "./core/pricing.js";
import { cardHold, cardWriters, heldToOf, holdMetaOf } from "./core/meta-words.js";
import { DRAIN_MS } from "./core/stop-limits.js";
import { placeOfName } from "./core/model-caps.js";
import { poolName } from "./core/pool.js";
import { git, gitAbove, gitElsewhere, placeOf, repositoryAbove } from "./adapters/git/snapshot.js";
import { isAgentUpstream, isMachineUpstream } from "./core/schema.js";
import { prefixRouteOf } from "./core/providers.js";
import { modelGroups, planStop, sameIdentity } from "./core/agent-limits.js";
import { httpDestination } from "./adapters/providers/http.js";
import { createInputCounter } from "./adapters/providers/input-count.js";
import { providerCounts } from "./app/provider-count.js";
import { filamentDestination, forgetOffline } from "./adapters/providers/filament.js";
import { fetchLimitsLifted } from "./adapters/providers/fetch.js";
import { UsageStore, redactSecrets } from "./services/records.js";
import { loopbackPost } from "./services/loopback.js";
import { OpLog, wireMemoryOps, wireHealthOps } from "./services/oplog.js";
import { watchLoopStalls } from "./services/loop-stall.js";
import { watchLoopHealth } from "./services/loop-health.js";
import { AGENT_WORK, AcpBridge } from "./adapters/agents/acp/bridge.js";
import { CODEX_SESSION_SWITCHES, CodexBridge } from "./adapters/agents/codex/bridge.js";
import { acpDestination, codexDestination, cursorDestination } from "./adapters/agents/destinations.js";
import { detectedAgentSeed, upstreamLogin } from "./adapters/agents/acp/detect.js";
import { createEventBus } from "./services/events.js";
import { createRunLog, DRIVE_DISK, runRetentionDays } from "./services/runs.js";
import { copyStores, createSafeCopies } from "./services/safe-copies.js";
import { createChangesKept } from "./services/changes-kept.js";
import { censusOf, postCensus } from "./services/memory-log.js";
import { textCopies } from "./adapters/tools/text-copies.js";
import { staticMemory } from "./http/static.js";
import { createLiveWords } from "./services/live-words.js";
import { createAccountPayments } from "./services/account-payments.js";
import { createAccountRoutes } from "./app/sessions/account-route.js";
import { createFallback } from "./app/sessions/fallback.js";
import { createFallbackPins } from "./app/sessions/fallback-pins.js";
import { createAgentAccounts } from "./services/agent-accounts.js";
import { createMachine } from "./services/machine.js";
import { UNREAD_DEVICE, createDevices, fullControl, heldGrant, ownAgents } from "./services/devices.js";
import { createOwner } from "./services/owner.js";
import { copiesRootOf, createCopies, folderKeyOf } from "./services/copies.js";
import { createVisits, embedSettings, visitStands, visitorOf } from "./services/embed.js";
import { createTransfers } from "./services/transfers.js";
import { createHandoverThere } from "./app/chat-handover-there.js";
import { callSteps, createChatCalling } from "./app/chat-calling.js";
import { createChatHandover } from "./app/chat-handover.js";
import { bringSteps, createBringBack } from "./app/bring-back.js";
import { atWorkIn, createClones } from "./app/project-clone.js";
import { createArrivals } from "./app/project-arrival.js";
import { createReturns } from "./app/project-return.js";
import { createMovePlaces } from "./app/move-places.js";
import { createMoveOffers } from "./app/move-offer.js";
import { branchFor, branchOff, changedIn, cloneWith, commitsSince, differs, fileAt, gitThere, goingWith, putRight, runMarks, stateOf } from "./adapters/git/move-repo.js";
import { branchThere, byGit, cloneAt, commitsNamed, hasOf, inTheWay, lfsNamed, packWork, putInPlace, standsAs, takeWork, takenBack, tipOf, treeDropped, treeMade, treePlaced, workDropped } from "./adapters/git/by-git.js";
import { busyIn, dropGit, gitOf, isIn, joinGit, linesThere, packGit, takeGit, tipsOf } from "./adapters/git/repo-back.js";
import { sweepKept } from "./services/move/kept-list.js";
import { awayWhy, createChatOwners } from "./services/chat-owner.js";
import { usePinBook } from "./services/machines/key-pins.js";
import { loadKey } from "./services/config/secrets.js";
import { createMoves } from "./services/move/index.js";
import { createMoveRecords } from "./services/move/records.js";
import { bundleKept, captureCopy, checkoutCopy, dropKept, importBundle, keepCapture, mirrorHas, mirrorHaves } from "./adapters/git/send.js";
import { createMachines } from "./services/machines/index.js";
import { createGroup } from "./services/group/index.js";
import { createEntry } from "./services/group/entry.js";
import { createGroupKeeper } from "./services/group/keeper.js";
import { markOf } from "./services/group/keys.js";
import { PERSON_KEY_MS, onPersonKey, sayGroupMoved, wantPersonKey } from "./services/group/person-port.js";
import { pinnedFetch } from "./services/machines/pinned.js";
import { appMachinesOf } from "./services/machines/app-machines.js";
import { machineMap } from "./services/machines/map.js";
import { createLanListener, lanNames } from "./services/lan-tls.js";
import { createLink } from "./services/link/index.js";
import { createPush } from "./services/push/index.js";
import { createTailnetShare, fileMemo } from "./services/tailscale.js";
import { createAgentLogins } from "./app/agent-logins.js";
import { createChatNamer } from "./app/chat-namer.js";
import { createChatWatchers } from "./app/chat-watchers.js";
import { createAgentSelf } from "./app/agent-self.js";
import { createCodingAgents } from "./app/coding-agents.js";
import { createRegistry } from "./adapters/agents/registry.js";
import { withholdFromAgents } from "./adapters/agents/agent-process.js";
import { createAgyFeed, withAgyFeed } from "./adapters/agents/agy-feed.js";
import { createAgyUsage } from "./adapters/agents/agy-usage.js";
import { createGrokUsage } from "./adapters/agents/grok-usage.js";
import { createInstalls } from "./adapters/agents/installs.js";
import { checkProgram } from "./adapters/agents/vet/check.js";
import { ownTested } from "./adapters/agents/tested.js";
import { adapterCli, claudeAdapterPackage, createClaudeCli } from "./adapters/agents/claude-cli.js";
import { createAgentUpdates } from "./app/agent-updates.js";
import { createLiveSpeed } from "./app/live-speed.js";
import { createTerminalService } from "./services/terminal.js";
import { SessionTurns } from "./services/session-turns.js";
import { SessionWriters } from "./services/session-writers.js";
import { createCacheChurnWatch } from "./services/cache-churn.js";
import { LISTED_KINDS, holderLabel } from "./services/memory/brain.js";
import { spawnTerminal, windowsPtyOf } from "./adapters/terminal/pty.js";
import { terminalUpgrade } from "./http/admin/terminal.js";
import { runSocketUpgrade } from "./http/admin/run-socket.js";
import { browserUpgrade } from "./http/admin/browser.js";
import { tunnelsFor } from "./http/admin/tunnel.js";
import { createBrowserHost } from "./app/browser/host.js";
import { createHeadlessHost, findChrome } from "./app/browser/headless-host.js";
import { createBrowsers } from "./app/browser/registry.js";
import { BROWSER } from "./app/agent/browser-tool.js";
import { filamentsOwn } from "./core/browser.js";
import { ruleFor, rulesFrom } from "./app/agent/rules.js";
import { addedFoldersOf, createAgentLoopTurn, exposedWords, folderVerdict, loopConfig, newFolderRefusal, outsideRootsWords, parseAgentModel, plainModelProblem, shareKeptOut } from "./app/agent/turn.js";
import { agentsMachines, judgedOutside, permissionMode } from "./app/agent/tools.js";
import { createLspPool } from "./adapters/lsp/pool.js";
import { agentKey, agentTitle } from "./core/catalogues.js";
import { forksOf, forkHeldBack, heldBack, leftBehind, ownWorktree, readWorktree, takeBack, worktreesOf } from "./adapters/git/places.js";
import { bringUncommitted } from "./adapters/git/carry.js";
import { taskFolders } from "./adapters/git/changes.js";
import { createSubagentRegistry } from "./app/agent/subagents.js";
import { createRemoteAgents, repoKeyOf, sendsKept } from "./app/agent/remote-agents.js";
import { createRemoteWork } from "./app/remote-work.js";
import { copiesOf, mergeFile, setCopiesHome, sweepTaskWorktrees, unsavedCopies } from "./adapters/git/worktree.js";
import { sweepVerificationCopies } from "./adapters/git/verification-copy.js";
import { routineBranches } from "./adapters/git/footprint.js";
import { createFootprint, deletedChatsWork } from "./app/git-footprint.js";
import { runOfBranch, runSlug } from "./core/routines.js";
import { REVIEWER, createSecondLook } from "./app/second-look.js";
import { createGraphRunner, memoryThreads } from "./app/agent/graph-runner.js";
import { createGraphNotes, graphNoteSources } from "./app/agent/graph-notes.js";
import { createTaskNotes } from "./services/task-notes.js";
import { createGuests } from "./app/agent-guests.js";
import { createAcpTurn } from "./app/acp-turn.js";
import { servedTo } from "./app/their-models.js";
import { agentModeOf, agentSessionOf, agentTurnModel, modelAtProviderOf, modelAway, upstreamOfModel, upstreamsOffProblem, walledProblem, walledUntil } from "./app/engine.js";
import { createModelBook } from "./app/model-book.js";
import { createConnectorLines } from "./app/connector-lines.js";
import { createMcpReach } from "./app/mcp-reach.js";
import { createSecretAsks } from "./app/secret-asks.js";
import { spaceProjectOf } from "./app/agent/space.js";
import { chatEffortOf, chooseModel as chooseModelOf, effortOf as effortOfModel, modelList as modelListOf, providerElsewhere, servedHere, subagentProblem } from "./core/model-choice.js";
import { wallWords } from "./core/provider-cause.js";
import { wireOwnTurns } from "./app/own-turns.js";
import { createPipeline } from "./app/pipeline/run.js";
import { McpToolServer } from "./http/mcp.js";
import { MemoryMcp } from "./http/memory-mcp.js";
import { CursorSdkBridge } from "./adapters/agents/cursor-sdk.js";
import { writeWhole } from "./adapters/agents/whole-file.js";
import * as qoder from "./adapters/providers/qoder.js";
import { HealthBoard, ConcurrencyGate } from "./services/health.js";
import { MemoryService } from "./services/memory/index.js";
import { keepTeamsBefore, moveTeamCards, moveTeamChats, movedTeams, teamsNotice } from "./app/teams-moved.js";
import { moveCursorCards, moveCursorChats, moveCursorConfig } from "./app/cursor-moved.js";
import { codexThreads } from "./services/memory/import/codex.js";
import { codexMovedOf, moveCodexCards, moveCodexChats, moveCodexConfig, ranBeforeOf } from "./app/codex-moved.js";
import { createArtifactStore } from "./services/artifacts.js";
import { createCommunity } from "./services/community.js";
import { SPACE_PRUNE_EVERY_MS, createSpaceStore } from "./services/spaces.js";
import { createSpaceFiles } from "./services/space-files.js";
import { createSpaceMachines } from "./services/space-machines.js";
import { NO_PROJECT_ID, normalizeCwd } from "./core/project-id.js";
import { createAgentCardStore } from "./services/agent-cards.js";
import { takesHttpMcp } from "./adapters/agents/acp/profile.js";
import { acpSessionSwitches, relayHere } from "./adapters/agents/acp/toolset.js";
import { switchesAtStart } from "./adapters/agents/acp/own-agents.js";
import { cardRunsProblem } from "./app/agent/grants.js";
import { configAsksLess, resolveChainSettings, sessionMetaOf, withMetaBacking } from "./services/session-settings.js";
import { sidecar } from "./adapters/sidecar/index.js";
import { createAgentTools } from "./app/agent-tools.js";
import { createAgentWindows } from "./app/agent-window/index.js";
import { tailLogged } from "./app/agent-window/log.js";
import { agentSkillFolders, skillsForAgent } from "./app/agent/skills.js";
import { allCommands, commandsOf, createBackgroundCommands, runningRecord, tellStoppedCommands } from "./app/agent/commands.js";
import { FOLDER_PARTS, MORE_KEPT_MS, changesOf, createStillOpen, moreOf } from "./app/agent/still-open.js";
import { createAgentTurns } from "./app/agent-inbox.js";
import { createToolTails } from "./app/agent/tool-tail.js";
import { createAdminHandler } from "./http/admin/index.js";
import { createMadeList } from "./app/sessions/made-list.js";
import { agentFileRefusal, agentFolderRefusal, cardWays } from "./http/admin/remote.js";
import { testUpstream } from "./app/upstream-test.js";
import { createResponsesFrontDoor } from "./http/responses.js";
import { LENT_IN_FLIGHT, createFrontDoor, lanDoor, mainDoor } from "./http/front-door.js";
import { createEmbedDoor, createEmbedListener } from "./http/embed-door.js";
import { createSiteMessages } from "./app/site-messages.js";
import { FEED_HOLDS_MS, copyClean, createOutsideFeed } from "./app/outside-feed.js";
import { chatCopy } from "./core/chat-export.js";
import { createWorkNow } from "./app/work-now.js";
import { createAsksWaiting } from "./app/asks-waiting.js";
import { createAtWork } from "./app/at-work.js";
import { createChatsListed } from "./app/chats-listed.js";
import { FEED_EVERY, createFeedReads } from "./app/feed-reads.js";
import { createFinishedMarks, endedWell } from "./app/chats-finished.js";
import { createPlaceMarks } from "./app/place-marks.js";
import { createChatFeed } from "./services/chat-feed.js";
import { createPhoneNotes } from "./app/phone-notes.js";
import { notesOf } from "./ui/harness/lib/phone-notes.js";
import { FEED_RULES } from "./ui/harness/lib/feed-rows.js";
import { machineLoadOf } from "./http/admin/system.js";
import { CHANGES_TTL_MS } from "./http/admin/git.js";
import { plainContent } from "./http/admin/embed.js";
import { createHookDoor } from "./http/hooks.js";
import { createAgentHookDoor } from "./http/agent-hooks.js";
import { GROK_ASK_ANSWER } from "./adapters/agents/acp/grok-ask.js";
import { artifactsDoor, artifactsListener, createArtifactsHandler, createPasses, hereKey, holderPass, localArtifactsDoor, passKeyIn, passedHere } from "./http/artifacts.js";
import { createFeeds } from "./services/artifact-feeds.js";
import { plan, dryRunWith } from "./app/plan.js";
import { dropForksOf, forkSession } from "./app/fork.js";
import { createSessions } from "./app/sessions/service.js";
import { createChatEvents } from "./app/sessions/mcp-events.js";
import { createThreadViews } from "./app/sessions/thread-views.js";
import { createMcpServers } from "./app/sessions/mcp-servers.js";
import { createMcpSignIns } from "./app/sessions/mcp-sign-in.js";
import { createConnectorDoor } from "./http/mcp-connector.js";
import { createResultStore } from "./app/result-store.js";
import { createSignInStore } from "./services/mcp-sign-ins.js";
import { createMcpListings } from "./services/mcp-listings.js";
import { STORE_FILES } from "./services/store-files.js";
import { createProviders } from "./app/providers.js";
import { LEFT_OPEN, TURN_RUNS, keepCutTurns, tellUnreadNotes } from "./app/sessions/cut-turns.js";
import { DEATHS_MOST, heldAtRestart, keepAsksAtStop, noteRunningAtStop, resumePlan, resumeCutTurns, stoppedTurns, takeRunningAtStop } from "./app/sessions/resume-cut.js";
import { afterStop } from "./app/sessions/turn-stop.js";
import { createModelCache } from "./app/models.js";
import { memoryTarget, modelsThatAnswer } from "./app/readiness.js";
import { createFinish, createLeftSpend } from "./app/finish.js";
import { commandsAtWork, flushWatcher, reapedWords, SHELLS_REAPED, watcherReports } from "./adapters/tools/shell.js";
import { endsCarriedOut, keepEnding, KILL_MS } from "./adapters/tools/kill-tree.js";
import { createKeepAwake } from "./adapters/tools/keep-awake.js";
import { helperFor, makeHelperSoon, procTreeReports } from "./adapters/tools/proc-tree.js";
import { cancelComeBack, comeBackKept, comeBackOf, comeBacksNow, disposeBackgroundShells, disposeSpills, endChatShells, envPassFrom, forgetUntold, keepComeBack, keepUntold, onComeBackChange, onShellFailed, onShellWake, onShellsChange, onShellWindow, onUntoldChange, onUntoldLost, runningShellCount, runningShells, runningShellsOf, SHELLS_STOP_MS, shellsAttended, sweepSpills, tellLater, untoldOf, useWakeClock, wakeDue, wakes } from "./adapters/tools/hands.js";
import { SYSTEM_WAKE_CLOCK } from "./adapters/tools/wake-clock.js";
import { WAKE_AGAIN_MS, createWaker } from "./app/sessions/wake.js";
import { createChatArrival } from "./app/sessions/chat-arrival.js";
import { createChatPackages } from "./app/sessions/chat-package.js";
import { createIdleWaker } from "./app/sessions/idle-wake.js";
import { OWED_CUT_AGE_MS, OWED_HOLD_MAX_MS, OWED_STAGGER_MS, createOwedKeeper, restoreOwed, staleWords, wakeOwedAtStart } from "./app/sessions/owed-wakes.js";
import { createSpaceSync } from "./app/space-sync.js";
import { createSpaceNews } from "./app/space-news.js";
import { createSpaceLanes, placeFiles } from "./app/space-lanes.js";
import { GITHUB_CLIENT_ID, dropLaid } from "./core/git-logins.js";
import { createGitLending } from "./app/git-lending.js";
import { createMemorySync } from "./app/memory-sync.js";
import { createSameSync } from "./app/same-sync.js";
import { agentsSource, settingsSource, skillKey, skillsSource } from "./app/same-sources.js";
import { createSameLedger } from "./services/same-ledger.js";
import { createProjectNames } from "./app/project-names.js";
import { createGitLogins } from "./app/git-logins.js";
import { createGitAccountStore } from "./services/git-accounts.js";
import { createGitHosts } from "./adapters/git/git-hosts.js";
import { createLoginDoor } from "./adapters/git/login-door.js";
import { createLoginFiles } from "./adapters/git/login-files.js";
import { folderSaid, loginsHere, systemSettings, tokenHere } from "./adapters/git/logins-here.js";
import { branchOf, remoteKeys, remoteOf, uncommittedIn } from "./adapters/git/inspect.js";
import { folderHung, folderThere } from "./adapters/git/folder-there.js";
import { repoStandingOf } from "./adapters/git/standing.js";
import { createDashboardRunner, JOBS_KEPT } from "./services/dashboard-runner.js";
import { createPulls } from "./app/space-pulls.js";
import { createAwake } from "./services/awake.js";
import { onPower } from "./services/power-port.js";
import { createAppRuns } from "./services/app-runs.js";
import { createAppSecrets, createCommandSecrets } from "./services/app-secrets.js";
import { gitLoginsFrom } from "./adapters/tools/git-login-env.js";
import { personEnvFresh, sealedFrom, sealedHider } from "./adapters/tools/passed-env.js";
import { hiddenFrom, redactorOf } from "./core/redact.js";
import { createAppSql } from "./services/app-sql.js";
import { createAppHooks } from "./services/app-hooks.js";
import { createRoutines } from "./app/routines.js";
import { createWatchEvents } from "./app/watchers/events.js";
import { createGuidance } from "./app/watchers/guidance.js";
import { createConnectionWatch } from "./app/watchers/connection.js";
import { createCommitWatch, placeAmongSoon } from "./app/watchers/commits.js";
import { createFileWatch } from "./app/watchers/files.js";
import { appSecretsOf, createScriptWatch } from "./app/watchers/script.js";
import { createWebhookWatch } from "./app/watchers/webhook.js";
import { createWatchHooks } from "./services/watch-hooks.js";
import { createWatchHookDoor } from "./http/watch-hooks.js";
import { createOwnTimes } from "./app/watchers/own-times.js";
import { createPacket } from "./app/watchers/packet.js";
import { commitsShown } from "./adapters/git/watch.js";
import { showText } from "./core/task-graph.js";
import { createSpaceAsks } from "./app/space-asks.js";
import { createOwnSpaces } from "./app/own-spaces.js";
import { createEverything } from "./app/everything.js";
import { createPluginSources } from "./app/plugin-sources.js";
import { createPlugins } from "./app/plugins.js";
import { createSkillStore } from "./app/skill-store.js";
import { packAtStart, waitWords } from "./app/provision.js";
import { lockWords } from "./core/pack.js";
import { cardSkillsText, libraryFinder, readCardSkills } from "./app/agent/card-skills.js";
import { createSkillLibrary } from "./app/skill-library.js";
import { createCrafterChats } from "./app/crafter-chats.js";
import { createPluginPlaces } from "./app/plugin-places.js";
import { createSkillPlaces } from "./app/skill-places.js";
import { createConnectorCatalogue } from "./app/connector-catalogue.js";
import { createSpaceTools } from "./app/space-tools.js";
import { createFilamentRows } from "./app/filament-rows.js";
import { fetchSource } from "./adapters/tools/source-fetch.js";
import { keepFromAgents } from "./adapters/tools/fs-fence.js";
import { engineState } from "./adapters/sidecar/install.js";
import { createDrafts } from "./app/space-drafts.js";
import { accountWords, ownAuthorization } from "./core/oauth.js";
import { runActionCommand, runCommand as runSourceCommand } from "./adapters/tools/source-command.js";
import { allowedFolderSoon } from "./http/admin/folder.js";
import { fewAtOnce } from "./core/at-once.js";
import { createResultDelivery } from "./app/result-delivery.js";
import { createThreads } from "./app/threads.js";
import { createRemoteThreads } from "./app/remote-threads.js";
import { createThreadArchive } from "./app/thread-archive.js";
import { createWorktreeSets } from "./app/worktree-sets.js";
import { createLetters } from "./app/letters.js";
import { createFlowRunner } from "./app/flow-runner.js";
import { createFlowStore } from "./services/flow-store.js";
import { createSavedFlows } from "./services/saved-flows.js";
import { FILAMENT } from "./core/relay-words.js";
import { createWorktreeCopies } from "./app/sessions/copies.js";
import { captureEnvironment, cachedCapture, clockOf, cliCommand, systemOf } from "./app/agent/environment.js";
import { initTokenCalib, disposeTokenCalib } from "./services/token-calib.js";
import { teamsSpendOf, usageOf } from "./services/spend.js";
import { readBody, checkInboundAuth, loopbackTrusted, pressHeld, readsEverySession } from "./http/guards.js";
import { createTelemetry, installKindOf, officialBuild, takeInstallChoice } from "./services/telemetry.js";
import { changeFields } from "./app/config-fields.js";
import { PAST_TEAM_WORDS } from "./core/legacy-teams.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const VERSION = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")).version;
/** The most of an alert's words its banner keeps. */
export const ALERT_CHARS = 300;
const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
/** How often the marks' holds past their time are swept after the start's sweep (the owner's of 11-09). */
const MARKS_SWEEP_EVERY_MS = 6 * 3600_000;
/** A folder's path to compare by: resolved, in one case on Windows. @param {string} p */
const pathKey = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
// `autoInstall`: this process installs memory's engine by itself when it is missing (HarnessV3-AtHome AH-D2), armed
// once the server listens. The CLI asks for it; tests never do. `supervisor`: what starts Filament again once it stops
// ("desktop", the Filament app), or null when nothing does: the harness's Restart says so before it acts (HarnessV4_Settings_Plan HC-66).
/**
 * The command line's port and host (`createConfigStore`), and the stand-ins, clocks and waits a test hands in.
 * @typedef {{ port?: number, host?: string, pack?: string, terminalSpawn?: any, importHome?: string, spaceMachinesMs?: number,
 *   holdWriters?: boolean, cursorSdkLoader?: any, signInOf?: any, registryFetch?: any, agentCheck?: any,
 *   agentTested?: () => import("./adapters/agents/tested.js").TestedSet, stillOpenNow?: () => number,
 *   callClock?: any, findChrome?: () => string, chromeSpawn?: any, heartbeatMs?: number, unwatchedCallMs?: number, bgTaskIdleMs?: number, environment?: any,
 *   today?: any, wakeClock?: any, idleWakeMinuteMs?: number | ((chat: string) => number), wakeAgainMs?: number[], owedStaggerMs?: number, firewall?: any,
 *   requestMs?: number, agentHookHeldMs?: number, lanHost?: string, tailnet?: any, owedHoldMs?: number, [key: string]: any }} AppOverrides
 */
/**
 * @param {{ dataDir: string, overrides?: AppOverrides, onShutdown?: () => void, autoInstall?: boolean, supervisor?: string | null, telemetry?: boolean }} [o]
 */
export function createApp({ dataDir, overrides = {}, onShutdown = () => process.exit(0), autoInstall = false, supervisor = null, telemetry: sendsTelemetry = false } = /** @type {any} */ ({})) {
  // The version every call of Filament's own goes out under, said to core once (core/headers.js `ownUserAgent`).
  wireOwnVersion(VERSION);
  /** The stop under way, once one was asked. @type {Promise<void> | null} */
  let stopsNow = null;
  /** Whether the start still goes on with what the last stop left: cut turns, wakes owed, cards, routines. */
  let goingOn = true;
  let draining = false; // set by /api/shutdown and stop(): new model requests are refused while in-flight turns finish
  /** Where Filament listens since it started: a host or port saved since waits for a restart (HC-67). @type {{ host: string, port: number } | null} */
  let listening = null;
  /** The listener's own address once it listens (`server.address()`). @type {import("node:net").AddressInfo | null} */
  let boundAt = null;
  /** The port Filament's calls to itself go to: where it listens, not a port saved since. Before it listens, the config's. */
  const selfPort = () => listening?.port ?? config.get().server.port;
  /** Where Filament reaches itself (`selfAddress`): the address it listens on, once it does; before that, the config's. */
  const selfBase = () => selfAddress(boundAt ?? { host: config.get().server.host, port: selfPort() });
  /** This machine's claim to a data folder that moves between machines (`filament start --machine-number`); null for any other. @type {import("./services/lease.js").Lease | null} */
  const lease = overrides.lease ?? null;
  if (lease)
    try {
      copyStores({ dataDir, version: VERSION, left: lease.left });
    } catch (/** @type {any} */ e) {
      console.error(`[Filament] the settings files could not be copied aside (${e?.message || e})`);
    }
  // The live configuration; the first-run seed (which coding agents this machine has) is the bridge's knowledge, handed in here.
  const config = createConfigStore({ dataDir, overrides, agents: detectedAgentSeed });
  const shippedSkills = join(__dirname, "skills");
  // The pack this start loads (app/provision.js): its agents, skills and connectors stand in the Library beside the
  // person's, its settings under their defaults. Nothing of it is saved.
  const { pack, problem: packProblem } = packAtStart(
    { named: overrides.pack, kept: config.get().server.pack },
    { runsProblem: cardRunsProblem, shippedDir: shippedSkills },
  );
  if (pack) config.usePack(pack);
  const unwithhold = withholdFromAgents(pack?.keys ?? []);
  // This data folder kept from another machine's agents' calls (adapters/tools/fs-fence.js `keepFromAgents`, s0d): its
  // owner key makes a reader this computer's owner. Let go of at the stop.
  const unkeepData = keepFromAgents(dataDir);
  // Token calibration learns from receipts only (the usage every real reply states) — never a provider call. Off in
  // the config stands it down entirely: nothing observed, nothing applied.
  const calibFile = config.get().observability?.tokenCalibration === false ? null : join(dataDir, "token-calib.json");
  // A coding agent's upstream is never calibrated: what it states is its own context's count, not a request's. Its
  // model borrows the factor of the model its turns name, learned on an upstream that is.
  const agentUpstream = (/** @type {string} */ id) => (config.get().upstreams || []).some((/** @type {any} */ u) => String(u.id).toLowerCase() === id.toLowerCase() && isAgentUpstream(u));
  // A factor learned before the estimator read an OpenAI Responses body whole is held where the upstream sends, or may
  // send, one: an OpenAI-style upstream not set to Chat Completions (`auto` may have moved to Responses), or one no
  // longer configured, whose wire nobody can say.
  const mayBeResponses = (/** @type {string} */ id) => {
    const u = (config.get().upstreams || []).find((/** @type {any} */ x) => String(x.id).toLowerCase() === id.toLowerCase());
    return !u || ((u.type === "openai" || u.type === "openai-compatible") && u.wireApi !== "chat-completions");
  };
  initTokenCalib(calibFile ? { file: calibFile, log: (l, m) => log(l, m), uncalibrated: agentUpstream, doubtful: mayBeResponses } : {});
  /** The logs keep what only developer mode shows while it is on (Settings › General). */
  const detailed = () => config.get().ui?.developerMode === true;
  const usage = new UsageStore({ dataDir, options: config.get().observability, detailed });
  // The operation log: everything that is not a model call. Kept beside the request store because `filament log` shows
  // both in one feed, and because a health cooldown or a config change is exactly the context a request row lacks.
  const ops = new OpLog({ dataDir, options: config.get().observability, detailed, log: (l, m) => log(l, m) });
  // A held event loop is an operation (BUG-19, F3 item 17): the server can say when it, not the browser, was the wait.
  const stalls = watchLoopStalls({ ops });
  const startedAt = Date.now();
  const events = createEventBus(); // the bus everything is published on
  const sseClients = new Set(); // the open pages' streams, so shutdown can end them
  /** Stops for other commands and those each would interrupt, by when they began. @type {Map<() => Promise<unknown>, () => number[]>} */
  const atStop = new Map();
  const othersCommands = () => [...atStop.values()].flatMap((commands) => commands());
  const log = (level, ...args) => {
    if (LEVELS[level] <= LEVELS[config.get().server.logLevel || "info"])
      console[level === "debug" ? "log" : level](
        `[Filament] ${new Date().toISOString()} ${level.toUpperCase()}`,
        ...args,
      );
    // Warnings and errors become durable operations. This is the cheapest large win in the whole observability work:
    // 94 log() call sites used to go to stdout and vanish on restart, and now the interesting ones are on the System
    // tab with a timestamp. Messages from the op log itself are skipped, or a failed write would log a failure to
    // write, forever.
    if ((level === "warn" || level === "error") && ops) {
      const msg = String(args[0] ?? "");
      // Redacted, because a warn/error message is not always Filament's own words: the upstream-error paths interpolate
      // the provider's response body, and a gateway that echoes an Authorization value in a 401 would otherwise put it
      // in ops.jsonl, over SSE and on screen. The config path redacts for the same reason.
      if (msg && !msg.startsWith("ops:")) {
        const safe = String(redactSecrets(msg));
        ops.record("log", safe.slice(0, 300), {
          level,
          detail:
            args.length > 1
              ? {
                  extra: String(
                    redactSecrets(
                      args
                        .slice(1)
                        .map((a) => String(a))
                        .join(" "),
                    ),
                  ).slice(0, 160),
                }
              : null,
        });
      }
    }
  };
  if (packProblem) log("warn", `pack: ${packProblem}. Filament started without it`);
  if (pack) log("info", `pack: ${pack.name} (${pack.dir})${pack.agent ? `, chats open with @${pack.agent}` : ""}${lockWords(pack)}`);
  for (const w of pack?.waits ?? []) log("warn", `pack: ${waitWords(w)}`);
  // Cursor's CLI became Grok Build / Cursor (app/cursor-moved.js): its connections move once, before any service reads
  // the settings; its chats and cards follow once their stores stand. A failure is said, and the next start tries again.
  try {
    moveCursorConfig({ dataDir, config, log });
  } catch (/** @type {any} */ e) {
    log("warn", `cursor moved: your Cursor connection could not move onto Grok Build / Cursor (${e?.message || e}): the next start tries again`);
  }
  // One Codex, in a folder of its own (app/codex-moved.js): the account its sub-agents ran on apart becomes it, once.
  try {
    moveCodexConfig({ dataDir, config, log });
  } catch (/** @type {any} */ e) {
    log("warn", `codex moved: your Codex accounts could not become one (${e?.message || e}): the next start tries again`);
  }
  // Teams became orchestrators (the plan's p8): what Teams left is read and kept once, before the card store is made
  // (app/teams-moved.js). The move itself follows once the cards and the archive stand; a failure is said, and the next
  // start goes on where this one stopped, from the same files.
  try {
    keepTeamsBefore({ dataDir, teamsOn: config.loaded.retired.teams, defaults: config.get().sessions?.defaults });
  } catch (/** @type {any} */ e) {
    log("warn", `teams moved: what Teams left could not be read (${e?.message || e}): the next start tries again`);
  }
  // A loop slow short of a stall is said in the server's log: its p99 delay past 100 ms, at most a line a minute.
  const loopHealth = watchLoopHealth({ log });
  // This machine's id and name, as another Filament that adds it knows it (/.well-known/filament, /api/state).
  const machine = createMachine({ dataDir, log });
  // The devices paired with it and the codes that pair them: the admin API, its stream and its sockets know them. A
  // browser here is paired at this Filament's own name under localhost, and taken there alone.
  const devices = createDevices({ dataDir, log, pageHost: () => machine.pageHost() });
  // This computer's key to the admin API (services/owner.js), minted as Filament listens: its own programs send it.
  const owner = createOwner({ dataDir, log });
  /**
   * Why another machine's agents' chat without Full control may not work in a folder, judged at each of its turns as it
   * was as it started (http/admin/remote.js `agentFolderRefusal`; the fc-review's), and where a thread of it would; null
   * where it may. @param {string} cwd @param {string | null | undefined} device
   */
  const fencedFolder = (cwd, device) =>
    agentFolderRefusal(cwd, { dataDir, roots: config.get().agentLoop?.roots || [], folders: memory.chatFolders({ person: true }), doing: "work", ...remoteCopies.fenceOf(device || "") });
  // Where another machine's agents work in a copy of their project (services/copies.js, the remote plan's cp-root).
  const remoteCopies = createCopies({ dataDir, root: copiesRootOf(), devices, log, removeFolder: (f) => removeTree(f, { tries: 5, delayMs: 200 }) });
  // The copies of a project another machine sends here for its agents, taken into its mirror in that machine's store.
  const transfers = createTransfers({ copies: remoteCopies, take: importBundle, haves: mirrorHaves, has: mirrorHas, checkout: checkoutCopy, capture: captureCopy, keep: keepCapture, kept: bundleKept, drop: dropKept, log });
  // Which chats are another machine's, or on their way there (Continue on another machine): asked at every door that writes in one.
  const chatOwners = createChatOwners({ dir: join(dataDir, "chat-owners"), log, onChange: (chainIds) => chatsMoved(chainIds) });
  // Projects copied to another paired machine and from it, each copy in a process of its own (services/move).
  /** What another machine asks of a copy it drives here beside the copy's own calls, by the side this machine is: what comes (app/chat-handover-there.js), what changed here since (app/bring-back.js), a chat of this machine's it asks for (app/chat-calling.js). @type {Record<"landing" | "source" | "line", Record<string, import("./services/move/index.js").Step>>} */
  const moveSteps = { landing: {}, source: {}, line: {} };
  usePinBook(dataDir); // a machine whose certificate its key renewed is that machine still, in every call from here
  const moves = createMoves({ dataDir, devices, git: gitElsewhere, steps: moveSteps, busy: () => sessions.running().length > 0, log });
  if (process.env.FILAMENT_COPIES_DIR && remoteCopies.root !== resolve(process.env.FILAMENT_COPIES_DIR.trim()))
    log("warn", `[copies] FILAMENT_COPIES_DIR names a drive's root or a home folder, which a Clear would empty: copies are kept in ${remoteCopies.root}`);
  // The machines it is paired with as a device, where its agents send work (services/machines, the remote-agents plan).
  const machines = createMachines({ dataDir });
  // The person's machines as one group (services/group): who they are by their keys, how each enters another, and what
  // keeps this one up with them once Filament listens. The person's key is the app's to keep, where it runs this one.
  const group = createGroup({ dataDir, machine: () => machine.get(), kind: () => (pressHeld() ? "desktop" : "server"), log });
  const groupEntry = createEntry({ group });
  /** A fetch for each certificate pinned, its connections kept. @type {Map<string, typeof fetch>} */
  const pinnedFor = new Map();
  // The lines to them from anywhere, where no address of theirs answers (services/link): off until server.link says so.
  const link = createLink({
    group,
    settings: () => config.get().server.link,
    take: (stream, from) => lan.take(stream, from),
    takeArt: (stream, from) => artLan.take(stream, from),
    print: () => lan.print(),
    phones: () => devices.phones(),
    dataDir,
    log,
    onMoved: () => {
      events.publish("config", { type: "group" });
      sayGroupMoved();
      groupKeeper.look();
    },
    onLost: (mark) => groupKeeper.lost(mark),
    ...(overrides.link ?? {}),
  });
  devices.onRevoke(() => link.look());
  // The person's phones, told of a chat while their app is out of sight (services/push), by the push key their machines share.
  const push = createPush({
    dataDir,
    encrypt: () => config.get().server?.encryptSecrets !== false,
    log,
    ask: (mark) => groupKeeper.asks(mark, "push", {}),
    tell: () => groupKeeper.soon({ own: true }),
    onMoved: () => {
      events.publish("config", { type: "push" });
      phoneNotes.moved();
    },
    ...(overrides.push ?? {}),
  });
  devices.onRevoke((id) => push.drop(id));
  const groupKeeper = createGroupKeeper({
    link,
    group,
    devices,
    machines,
    ways: () => overrides.groupWays?.() ?? cardWays(lan.state(), tailnet.state()),
    fetchFor: ({ url, fingerprint }) => {
      if (!fingerprint) return fetch;
      // Over the line from anywhere the port is this computer's own, and what it waits for is the line being laid.
      const line = link.isWay(url), key = `${line} ${fingerprint}`;
      const f = pinnedFor.get(key) ?? pinnedFetch(fingerprint, { connectMs: line ? 10_000 : 4000 });
      pinnedFor.set(key, f);
      return f;
    },
    log,
    shares: {
      git: { said: (mark) => gitLogins.saidTo(mark), heard: (mark, list) => gitLending.heard(mark, list) },
      memory: { said: (mark) => memorySync.said(mark), heard: (mark, said) => memorySync.heard(mark, said) },
      same: { said: (mark) => sameSync.said(mark), heard: (mark, said) => sameSync.heard(mark, said) },
      push: { said: () => (group.rentedHere() ? undefined : push.said()), heard: (mark, said) => void push.heard(mark, said) },
      phones: { said: () => (group.rentedHere() ? undefined : devices.endedPhones()), heard: (mark, said) => void (ownMachine(mark) && devices.phonesEnded(said)) },
    },
    ...(overrides.groupMs ? { everyMs: overrides.groupMs } : {}),
    onMoved: () => {
      gitLending.look();
      memorySync.look();
      sameSync.machines();
      events.publish("config", { type: "group" });
      sayGroupMoved();
    },
  });
  /** The name of one of the person's own machines that may share with this one, by its mark; null for any other. @param {string} mark */
  const ownMachine = (mark) => {
    const m = group.member(mark);
    return m?.role === "own" && !m.blocked ? m.card?.name || "one of your machines" : null;
  };
  /** Whether the agents of the device `id` are another of the person's own machines' (devices.js `ownAgents`). @param {string | null | undefined} id */
  const ownDevice = (id) => ownAgents(devices, id, (mark) => group.member(mark));
  /** Whether the agents' device `id` is told who serves the models here, and what keeps one from running. @param {string | null | undefined} id */
  const tellsProviders = (id) => ownDevice(id) || fullControl(devices, id);
  const gitAccounts = createGitAccountStore({ dataDir, encrypt: () => config.get().server?.encryptSecrets !== false, log });
  /** What the person's other machines lend this one. */
  const gitLending = createGitLending({
    heard: gitAccounts.get().heard,
    keep: (heard) => gitAccounts.set({ heard }),
    member: (mark) => group.member(mark),
    awake: (mark) => groupKeeper.awake(mark),
    ask: (mark, ask) => groupKeeper.gitLogin(mark, ask),
    changed: () => void gitLogins.lentChanged().catch((/** @type {any} */ e) => log("warn", `git accounts: what your other machines lend could not be taken (${e?.message || e})`)),
  });
  const projectNames = createProjectNames();
  /** The same memories on the person's own machines (Settings › Machines, "The same on your machines"). */
  const memorySync = createMemorySync({
    archive: () => memory.archive ?? null,
    kept: () => {
      if (config.get().server?.same?.memories === false) return "switched off";
      if (!memory.enabled()) return "Memory is off here.";
      if (group.rentedHere()) return "This is a server you rent.";
      if (embedNow.settings.enabled && embedNow.settings.memory) return "Visitors of your website use this machine's memory, so it shares none with your others.";
      return "";
    },
    me: () => markOf(group.key()),
    peer: ownMachine,
    ask: (mark, q) => groupKeeper.asks(mark, "memory", q),
    named: (projects) => projectNames.of(projects, (id) => memory.archive?.sync.projectNames(id) ?? []),
    came: (moved) => memory.machineSaid(moved),
    tell: () => groupKeeper.soon({ own: true }),
    changed: () => events.publish("config", { type: "group" }),
    ...(overrides.memorySyncMs ? { quietMs: overrides.memorySyncMs, tellMs: overrides.memorySyncMs } : {}),
    log,
  });
  /**
   * The same settings, saved agents and skills there. Each source reaches its store as it is asked: the chats' and the
   * skills' are made further down.
   */
  const sameLedger = createSameLedger({ file: join(dataDir, "same.json"), me: () => markOf(group.key()), version: VERSION, log });
  const sameSync = createSameSync({
    ledger: sameLedger,
    sources: [
      settingsSource({ config, defaults: { patchDefaults: (change) => sessions.patchDefaults(change) }, refuse: (was, next) => (configAsksLess(was, next) ? "it would let agents do more here: set it on this machine" : null) }),
      agentsSource({ shared: () => agentCards.shared(), takeShared: (list) => agentCards.takeShared(list) }, () => events.publish("config", { type: "agents-changed" })),
      skillsSource({ store: () => skillStore, dir: join(dataDir, "skills"), kept: sameLedger.kept, log }),
    ],
    kept: () => (config.get().server?.same?.settings === false ? "switched off" : group.rentedHere() ? "This is a server you rent." : pack ? `The pack ${pack.name} sets this machine up.` : ""),
    peer: ownMachine,
    ask: (mark, q) => groupKeeper.asks(mark, "same", q),
    tell: () => groupKeeper.soon({ own: true }),
    changed: () => events.publish("config", { type: "group" }),
    ...(overrides.memorySyncMs ? { quietMs: overrides.memorySyncMs, tellMs: overrides.memorySyncMs } : {}),
    log,
  });
  /** What another of the person's own machines asks of this one, by the name of what is shared (services/group/keeper.js `asks`). @param {string} mark @param {string} what @param {any} q */
  const shared = async (mark, what, q) => {
    const says = what === "memory" ? await memorySync.answer(q, mark) : what === "same" ? await sameSync.answer(q, mark) : what === "push" ? push.answer() : { why: "its Filament is older and does not share that yet: update it" };
    // One removed or shut out while it was read is told nothing.
    return ownMachine(mark) ? says : { off: true, why: "it is none of your machines now" };
  };
  // The person's git accounts (Settings › Git accounts), which git, gh and pull requests use in whatever Filament starts
  // (adapters/tools/git-login-env.js).
  // A Filament started in one of its own terminals has what the other lays in, whose door is not this one's.
  dropLaid(process.env);
  const gitLogins = createGitLogins({
    store: gitAccounts,
    hosts: createGitHosts({ fetchImpl: overrides.gitHostFetch || globalThis.fetch }),
    files: createLoginFiles({ dir: join(dataDir, "git-logins") }),
    door: (answer) => createLoginDoor({ dir: join(dataDir, "git-door"), answer }),
    here: overrides.gitLoginsHere || { found: loginsHere, token: tokenHere, system: systemSettings },
    folder: folderSaid,
    clientId: overrides.githubClientId ?? GITHUB_CLIENT_ID,
    lent: gitLending,
    changed: () => events.publish("config", { type: "git-accounts" }),
    told: () => groupKeeper.soon(),
    log,
  });
  const stopGitLogins = gitLoginsFrom(gitLogins.env);
  // The desktop app hears this computer go to sleep and wake: the person's other machines hear it from here.
  onPower((move) => {
    log("info", move === "suspend" ? "this computer goes to sleep" : "this computer is awake again");
    if (move === "suspend") void groupKeeper.sleeps();
    else groupKeeper.soon();
  });
  const movePlaces = createMovePlaces({ machines, own: () => machine.get() });
  // This Filament updated on the person's word from another machine's desktop app (the remote desk's s3d): where it is a
  // server build systemd runs, `filament update --wait` in a unit of systemd's own (cli/update.js).
  const selfUpdate = createSelfUpdate({ dataDir, supervisor });
  // Run on (the remote desk's s2b): a folder of the person's sent to one of those machines for a chat of theirs, and
  // what it changed brought back (app/remote-work.js), over this Filament's agents' device there. Its whole repository
  // goes and comes back, so that is judged as a chat's folder is; and a bring back writes in the repository's turn,
  // beside no sub-agent's Apply.
  /** Why no chat of this machine may work in a folder, in words; "" where one may. @param {string} folder */
  const mayWorkIn = (folder) => {
    const v = folderVerdict(config.get(), folder, { person: true });
    return v.ok ? "" : v.why === "outside" ? outsideRootsWords(folder) : `${folder} is no folder a chat may work in here`;
  };
  const remoteWork = createRemoteWork({
    dataDir,
    remote: createRemoteAgents({ machines, sourceSet: (root, id) => memory.archive ? worktreeSets().remoteSource(root, id) : Promise.resolve(null) }),
    sets: () => memory.archive ? worktreeSets() : null,
    may: mayWorkIn,
    inRepo: (repo, fn) => subagents.inRepoAhead(repo, fn),
    clock: () => memory?.archive?.roundsNow() ?? Date.now(),
    wrote: (o) =>
      placeOf(o.repo).then((at) => {
        if (at.place) memory?.recordNoChats({ place: at.place, own: o.paths, since: o.since });
      }, () => {}),
    log,
  });
  // Every call to a provider goes without Node's two hidden 300 s limits (adapters/providers/fetch.js); a Node that
  // keeps its fetch's dispatcher out of reach keeps them, said once here (HarnessV3-FailurePoints §4 A).
  if (!fetchLimitsLifted())
    log("warn", "providers: this Node keeps its fetch's dispatcher out of Filament's reach, so a provider's reply that takes more than 300 s to start, or pauses for more than 300 s, still fails there");
  usage.on("event", (ev) => events.publish("record", ev));
  usage.on("warn", (m) => log("warn", m));
  /** Whether memory has opened and what the last stop left is settled (`openMemory`): set once, as Filament starts. */
  let opened = false;
  /** @type {(wentOver: boolean) => void} */
  let openedNow = () => {};
  /** Memory's open ended: true where it went over every run the last process left open (`openMemory`). @type {Promise<boolean>} */
  const openedAtStart = new Promise((r) => (openedNow = r));
  // The run log: every `run:<id>` topic on the bus, numbered per run and appended to runs/<id>.jsonl (the harness's replay).
  // Its sweep waits for memory's open to settle the runs the last process left open, and keeps those an open has not
  // gone over.
  const runs = createRunLog({ events, dataDir, config: config.get, log, ops, sweepAfter: openedAtStart, settles: ["subagent", ...TURN_RUNS], ...(lease ? { disk: DRIVE_DISK } : {}) });
  // A running turn's speed on its run, for the composer's gauge: the figure the tray reads (app/live-speed.js).
  const liveSpeed = createLiveSpeed(runs, events);
  usage.writingSpeed = liveSpeed.of;
  usage.on("event", liveSpeed.heard);
  // A turn's and a run's changes, cut to the rows their cards draw, kept on disk across a restart where their walk was
  // slow (the owner's of 11-18): a turn's go with its chat, a run's past the run log's retention.
  const changesKept = {
    turns: createChangesKept({ dir: dataDir ? join(dataDir, "changes-kept", "turns") : null, log }),
    runs: createChangesKept({ dir: dataDir ? join(dataDir, "changes-kept", "runs") : null, log, maxAgeDays: () => runRetentionDays(config.get()) }),
  };
  void changesKept.turns.sweep();
  void changesKept.runs.sweep();
  // A running agent turn's words, held while it runs (HarnessV3-Launch LD-D16): a page that joins the turn reads them
  // beside its run's events, since the run log keeps a round's words only when the round ends.
  const liveWords = createLiveWords();
  // The integrated terminals (B4): PTY sessions the harness pane attaches to; killed wholesale at shutdown. A test
  // hands in a stand-in for node-pty (`terminalSpawn`): the program and its environment are still assembled here.
  const terminal = createTerminalService({
    log: (m) => log("info", m),
    windowsPty: windowsPtyOf(),
    spawn: (o) => {
      const r = spawnTerminal({ ...o, ...(overrides.terminalSpawn ? { spawn: overrides.terminalSpawn } : {}) });
      if (!r.ok) throw new Error(r.error);
      return r.pty;
    },
    // A terminal closed, or ended with Filament, is among the ends its stop waits for (t-stop-all).
    ending: (end) => void keepEnding(end),
    endMs: KILL_MS,
  });
  // One stream, two item types (a page tells them apart): `{record}`, and `{type:"op"}` for an operation.
  ops.on("op", (op) => events.publish("op", { type: "op", op }));
  ops.on("warn", (m) => log("warn", m));
  // Every save or reload, whether or not the op log is on, with the version it made: the harness re-reads its model
  // catalogue without a page load, and an open Settings page re-reads its draft or says it is stale (HS-D3). A change
  // written in place (a sign-in's tokens) reaches them too: it is told at its save.
  config.onSaved((version) => events.publish("config", { type: "config-changed", version }));
  // The person's key from the app that runs this Filament, or one kept here where the app keeps none; another asked of it
  // where that one speaks for this machine no more. And where this machine answers told again once a save moved it.
  const unhearPerson = onPersonKey(({ key, fresh }) => {
    if (!key) group.filePerson();
    else if (!group.takePerson(key, { fresh })) wantPersonKey();
  });
  group.onChange((c) => void (c.keyless && wantPersonKey()));
  /** A key of the person's at hand where one can be, as a row that signs begins (http/admin/group.js). */
  const personHere = async () => {
    if (group.personKey()) return;
    if (!pressHeld()) return group.filePerson();
    wantPersonKey();
    await group.personSoon(PERSON_KEY_MS);
  };
  config.onSaved(() => void Promise.resolve(lan.settled?.()).then(() => groupKeeper.look()));
  config.onSaved(() => void link.apply());
  for (const prob of config.loaded.secretProblems)
    log("warn", `secret could not be read: ${prob}. Type it again where it is set: Settings › Providers, Coding agents or All settings.`);
  const bridge = new AcpBridge({
    log,
    stateFile: join(dataDir, "acp-sessions.json"),
    profilesFile: join(dataDir, "acp-profiles.json"),
    // Filament's hooks before Antigravity's tool calls, a folder a conversation (acp/agy-hooks.js).
    hooksDir: join(dataDir, "agent-hooks"),
  });
  // What an agent declared goes with it (HarnessV3-ACP AC0-1): one no longer configured is let go of at start and on
  // every save.
  bridge.profiles.retain(config.get().upstreams || []);
  config.onChange((c) => bridge.profiles.retain(c.upstreams || []));
  // Long-term memory: Filament's own archive plus Mnemosyne as a child process (docs/memory-architecture.md).
  // The saved agents (HarnessV4_Tasks E15): one store, read by the admin routes and by every launch that names a card.
  /** The plugins installed, made further down: their agents are cards too (HarnessV4_SpacesPlugins_Plan B3). @type {{ agents: () => any[] } | null} */
  let pluginsOfCards = null;
  /** Your skills, made further down: a skill added to a card is one of them (the owner's of 12-11). @type {{ named: (name: string) => { name: string } } | null} */
  let skillsOfCards = null;
  const agentCards = createAgentCardStore({
    dataDir,
    log,
    onChanged: () => sameSync.look("agents"),
    onRemoved: (tag) => sameSync.deleted(`agent:${tag}`),
    runsProblem: cardRunsProblem,
    pack,
    plugins: () => pluginsOfCards?.agents() ?? [],
    skillNamed: (name) => {
      if (!skillsOfCards) return name;
      try {
        return skillsOfCards.named(name).name;
      } catch {
        return null;
      }
    },
  });
  // The artifacts (HarnessV4_Artifacts_Plan E18): pages agents make, kept in the data folder with their versions —
  // published by the agent's tool on both engines, answered on their own addresses by the front door's fence. Each
  // version kept is said on the events stream (`artifacts`), which every page open on it follows (AF-D37), and so is
  // the developer's rename, pin and delete (AFC-83), and each change to what a page keeps (AFC-97).
  // An app's secrets (the Space Apps plan of 10-29): typed in Filament's own sheet, sealed as connector tokens are,
  // handed to its commands alone — and forgotten with the app.
  const appSecrets = createAppSecrets({ dataDir, encrypt: () => config.get().server?.encryptSecrets !== false, log });
  // The values the person pasted for the variables passed to commands (`agentLoop.envPass`), on the agent's secret card
  // or in Settings: sealed the same way, handed to commands, hidden in what they say — and forgotten with their name.
  /** A name in Variables passed to commands, as the platform reads one. @param {string} n */
  const passedKey = (n) => (process.platform === "win32" ? n.toUpperCase() : n);
  const commandSecrets = createCommandSecrets({
    dataDir,
    encrypt: () => config.get().server?.encryptSecrets !== false,
    log,
    pass: (name) => {
      const now = Array.isArray(config.get().agentLoop?.envPass) ? config.get().agentLoop.envPass.map(String) : [];
      if (now.some((n) => passedKey(n) === passedKey(name))) return;
      const was = config.get();
      const next = structuredClone(was);
      next.agentLoop = { ...next.agentLoop, envPass: [...now, name] };
      config.set(next);
      try {
        config.save();
      } catch (e) {
        config.set(was);
        throw e;
      }
    },
  });
  // A name taken off the list forgets its value once the list is saved so: a change that is undone before it is saved
  // forgets nothing.
  config.onSaved(() => {
    const c = config.get();
    const listed = new Set((Array.isArray(c.agentLoop?.envPass) ? c.agentLoop.envPass : []).map((n) => passedKey(String(n))));
    for (const name of Object.keys(commandSecrets.list()))
      if (!listed.has(passedKey(name)))
        try {
          commandSecrets.clear(name);
        } catch (/** @type {any} */ e) {
          log("warn", `command variables: ${name} left Variables passed to commands, but its value could not be forgotten: ${e?.message || e}`);
        }
  });
  // Its hooks' addresses (phase 4): a token each, made at its Keep — and forgotten with the app.
  const appHooks = createAppHooks({ dataDir, log });
  // Its own SQLite database (phase 4), run in a process apart at its page's ask — and forgotten with the app.
  const appSql = createAppSql({ dataDir, log: (line) => log("info", line), removeTree, drive: lease?.held ?? null });
  const artifactStore = createArtifactStore({
    dataDir,
    log,
    onPublished: (a, v) => events.publish("artifacts", { type: "artifact", name: a.name, v: v.v, title: a.title, ...(v.by.chain ? { chainId: v.by.chain } : {}) }),
    onChanged: (name, change) => {
      if (change === "deleted") {
        for (const [what, store] of /** @type {const} */ ([["secrets", appSecrets], ["hooks", appHooks]]))
          try {
            store.drop(name);
          } catch (/** @type {any} */ e) {
            log("warn", `app ${what}: ${name}'s could not be forgotten (${e?.message || e})`);
          }
        appSql.drop(name).catch((/** @type {any} */ e) => log("warn", `app database: ${name}'s could not be forgotten (${e?.message || e})`));
        // Its button running stops, and its runs go with it.
        try {
          dashboards.forget(name);
        } catch (/** @type {any} */ e) {
          log("warn", `app runs: ${name}'s could not be forgotten (${e?.message || e})`);
        }
      }
      events.publish("artifacts", { type: "artifact", name, change });
    },
    onData: (name, news) => events.publish("artifacts", { type: "artifact", name, change: "data", collection: news.collection }),
  });
  const memory = new MemoryService({
    sidecar,
    getConfig: config.get,
    dataDir,
    drive: lease?.held ?? null,
    log,
    selfBase,
    windowFor: (name) => windowForModel(name),
    // The records store: the facts fold's lineage walk reads it (Facade D2).
    records: usage,
    // Where a session's repository stands, read by git as its briefing is built (the owner's of 10-29); a folder the
    // fence refuses is not read, as the Worktrees page reads none (GWC-89), nor one whose share does not answer, looked
    // at off the server's thread first. The briefing names the newest commit alone (the memory plan's e1): one of each
    // is read.
    repoState: (/** @type {string} */ folder) =>
      repoStandingOf(folder, {
        commits: 1,
        own: 1,
        refusedOf: async (path) => {
          const f = await allowedFolderSoon(config.get(), path);
          return f.ok || f.status === 404 ? null : f.error;
        },
      }),
    // Whether memory may ask the disk of a folder a request names: a network share the folder rules keep out it may not
    // (`shareKeptOut`), nor one on a drive or share known not to answer now (`folderHung`, asking nothing), whose walk
    // up to its repository would hold the server's thread as long as the share; that folder stands in its own project,
    // as written, unkept, and is walked once its share answers.
    mayAsk: (/** @type {string} */ folder) => !shareKeptOut(config.get(), folder) && !folderHung(folder),
    agentCards,
    modelProblem: (/** @type {string} */ m) => subagentModelProblem(m),
    learningProblem: (name) => memoryTargetOf(name).problem,
    ...(overrides.importHome ? { home: overrides.importHome } : {}),
  });
  // What Filament keeps whole of the chats' tool answers where an agent's program, or the native loop, takes a head of
  // one (s6 g-results): a pointer reads it back a part at a time, memory on or off. Swept now and every few hours.
  const results = createResultStore({ dir: join(dataDir, "results"), log });
  memory.results = results;
  void results.sweep().catch((e) => log("warn", `[results] the sweep at start failed: ${e?.message || e}`));
  // Filament's own numbers a Dashboard reads (E18 step 7, AF-D12): the records' and the archive's, read-only,
  // answered on the Dashboard's own address and kept in its download.
  const artifactFeeds = createFeeds({ usage, archive: () => memory.archive });
  // The projects' Spaces (proposal_ux §4.14, U5 phase 8): one file per project in the data folder's `spaces`, each
  // change said on the bus's `space` topic, which an open Space follows. The agents' `space` tool finds a chat's by its
  // chain — the project it belongs to, its name, its `loop.tools` switch — read at each call, as the sessions service
  // is built further down. Where the archive cannot say, the chat has no Space.
  const spaceStore = createSpaceStore({
    dir: join(dataDir, "spaces"),
    events,
    log,
    // A project has a Space once the person makes one (the owner's of 10-29): nothing writes one into being.
    madeOnly: true,
    // A deleted Space past its 30 days is removed while Filament runs on, not at its next start alone (10-29).
    pruneEvery: SPACE_PRUNE_EVERY_MS,
    // A refusal to a chat's agent names another chat as that agent may read it (`space.apart`, below).
    apart: (chain) => space.apart(chain),
    // An archived project runs nothing by itself (r-itself, 11-12): the left bar's Archive project, read at each ask.
    archived: (project) => {
      try {
        return !!memory.archive?.projectArchived(project);
      } catch {
        return false;
      }
    },
    // A Space dropped with its project is written again only once its project is (A5).
    exists: (project) => {
      try {
        return !memory.archive || !!memory.archive.getProject(project);
      } catch {
        return true;
      }
    },
  });
  const safeCopies = lease
    ? createSafeCopies({
        dataDir,
        folder: () => memory.folderPath(),
        archive: () => memory.archive,
        version: VERSION,
        left: lease.left,
        log,
        say: (title, detail) => ops.record("archive", title, { sub: "safe-copy", level: "error", detail }),
      })
    : null;
  // The files attached to the Spaces' tasks (the owner's of 11-02): what no Space holds any more goes at the start, then
  // as often as the deleted Spaces are pruned.
  const spaceFiles = createSpaceFiles({ dir: join(dataDir, "space-files"), log });
  const sweepSpaceFiles = () => spaceFiles.sweep((project) => spaceStore.filesHeld(project));
  sweepSpaceFiles();
  const spaceFilesSweep = setInterval(sweepSpaceFiles, SPACE_PRUNE_EVERY_MS);
  spaceFilesSweep.unref?.();
  // A project a Space of your own shows gets that Space's connectors and plugins (the owner's word of 10-26): every
  // settings resolution asks the archive, which asks memory, which asks here.
  memory.spaceOf = (id) => {
    try {
      return spaceStore.ownAbove(id);
    } catch {
      return null;
    }
  };
  // Another machine's agents' chat whose device holds no Full control here runs with memory's recall and tools off: every
  // settings resolution asks the archive (archive.js `fenced`), which asks memory, which asks here, as the grant stands.
  memory.fullControlOf = (id) => fullControl(devices, id);
  // What the door a website's visitors come in by opens with, and their visits (services/embed.js). Their chats use
  // memory only where the settings say so, relayed the same way.
  // A pack that did not load took its lock and its agents with it: the door stays shut until a start with it.
  const doorNow = (/** @type {any} */ server) => {
    const now = embedSettings(server);
    return packProblem && now.settings.enabled && !now.problem ? { ...now, problem: `its pack did not load (${packProblem}): start Filament again once it does, or with server.pack empty` } : now;
  };
  let embedNow = doorNow(config.get().server);
  const visits = createVisits({ dataDir, stands: (v) => visitStands(v, embedNow.settings), log });
  memory.visitorsMemory = () => embedNow.settings.memory;
  memory.awayWhy = (chainId, o) => awayWhy(chatOwners, chainId, o) ?? (o?.held ? chatHandover.unopened(chainId) : null);
  /** @param {string} chainId */
  const chainRow = (chainId) => {
    try {
      return memory.archive?.getChain(String(chainId)) || null;
    } catch {
      return null;
    }
  };
  /** A chain's head (its name, its project, its kind), without its meta parsed or its settings opened. @param {string} chainId */
  const chainHeadOf = (chainId) => {
    try {
      return memory.archive?.chainHead(String(chainId)) || null;
    } catch {
      return null;
    }
  };
  /**
   * A chain's head with the named keys of its meta alone (archive.js `chainWith`): the meta grows with the chat, and is
   * never parsed whole for a key or two. @param {string} chainId @param {readonly string[]} keys
   */
  const chainKeys = (chainId, keys) => {
    try {
      return memory.archive?.chainWith(String(chainId), keys) || null;
    } catch {
      return null;
    }
  };
  /**
   * Whether the flow a box's chat is marked with goes on — running, holding, or cut by a stop — in the chat it is a
   * thread of (resume-cut.js `heldAtRestart`). One that ended, or went, holds its box's chat no more.
   * @param {string} chainId @param {{ id: string, box: string }} mark
   */
  const flowGoesOn = (chainId, mark) => {
    const main = memory?.archive?.threadsOf(String(chainId))?.from;
    if (!main || !flowRunner) return false;
    try {
      return ["running", "holds", "cut"].includes(flowRunner.get(main, String(mark.id))?.state);
    } catch {
      return false;
    }
  };
  /** @type {import("./app/agent/space.js").SpaceDeps & Required<Pick<import("./app/agent/space.js").SpaceDeps, "apart" | "cwdOf">>} */
  const space = {
    store: spaceStore,
    projectOf: (chainId) => {
      const p = chainHeadOf(chainId)?.project_id;
      return p && p !== NO_PROJECT_ID ? String(p) : null;
    },
    nameOf: (chainId) => String(chainHeadOf(chainId)?.title || "an untitled chat"),
    // A chat whose words no other chat's agent reads (core/space.js `readerNames`): one whose turns memory keeps to itself
    // (memory's `keptToItself`), or one a turn kept apart named (`meta.namedApart`). The person's pages name it all the same.
    apart: (chainId) => memory.keptToItself(String(chainId)) || !!chainKeys(chainId, ["namedApart"])?.meta.namedApart,
    on: (chainId) => {
      try {
        return !deps.sessions || deps.sessions.effectiveOf(chainId)?.loop?.tools?.space !== false;
      } catch {
        return true;
      }
    },
    // A routine a chat proposes runs on the model the chat runs on as it proposes it (HarnessV4_Space_Plan S6).
    modelOf: (chainId) => {
      try {
        return String(deps.sessions?.launchInfo?.(chainId)?.full || "");
      } catch {
        return "";
      }
    },
    // A chat's folder: the lane a repro's Fix it… starts in (HarnessV4_Space_Plan S7).
    cwdOf: (chainId) => {
      try {
        return String(deps.sessions?.launchInfo?.(chainId)?.cwd || "");
      } catch {
        return "";
      }
    },
    // The routine a chat is a run of (app/routines.js marks it), or the watcher whose turn is at work in it (`hostOf`):
    // no run starts another (HarnessV4_AgentsSpace_Plan SA-D10), whichever chat it runs in.
    runOf: (chainId) => {
      const m = chainKeys(chainId, ["routine"])?.meta.routine;
      if (m && typeof m === "object") return { title: String(m.title || "a routine") };
      const hosted = routines?.hostOf(String(chainId));
      return hosted ? { title: hosted.title, hosted: true } : null;
    },
    // A project's chats by name, the newest first: whom an agent's ask to tell names (HarnessV4_AgentsSpace_Plan SA-D7),
    // and its refusal lists to that agent's model. A chat whose turns memory keeps to itself is none of them (memory's
    // `keptToItself`): its name is its words, which no other chat's model is given; nor is a chat named by the words of a
    // turn kept apart (`meta.namedApart`).
    chatsOf: (project) => {
      try {
        return (memory.archive?.chainsForProject(project, { limit: 200, kinds: LISTED_KINDS }) || [])
          .filter((c) => !c.meta?.archived && !memory.keptToItself(String(c.id)))
          .map((c) => ({ chain: String(c.id), name: String((!c.meta?.namedApart && (c.title || c.preview)) || "an untitled chat") }));
      } catch {
        return [];
      }
    },
  };
  // A connection's tools for a Space's dashboards (HarnessV4_Space_Plan S4a): the project's MCP servers by name, with
  // their sign-ins — both made further down, so the door is built when a dashboard first asks.
  /** @type {ReturnType<typeof createMcpServers> | null} */
  let mcpServers = null;
  /** @type {import("./app/space-tools.js").SpaceTools | null} */
  let spaceTools = null;
  const spaceToolsNow = () =>
    (spaceTools ||= createSpaceTools({
      serverFor: (project, name) => (mcpServers ? mcpServers.serverFor(project, name) : { ok: false, error: "Filament is still starting" }),
      auth: mcpSignIns.auth,
      log,
    }));
  // A Space's dashboards that read by themselves (HarnessV4_Space_Plan S2): a kept one's commands run in its project's
  // folder as the Keep granted them, read when its page asks; its watches look in the background and write in What
  // happened. The drafts a project's chats publish show in its Space, reading nothing until they are kept.
  /** A project's folder, as the archive keeps it: where its apps' commands run and its folders are read. @param {string} project */
  const projectFolder = (project) => {
    try {
      return memory.archive?.getProject(project)?.cwd || null;
    } catch {
      return null;
    }
  };
  // One project's Space fed by every machine (the remote-agents plan's sp-cross): what each machine kept for the agents
  // writes in its Spaces of the same repository, pulled every minute once memory has opened (`afterListening`).
  const spaceMachines = createSpaceMachines({ spaces: spaceStore, machines, folderOf: projectFolder, remoteOf, log, ...(overrides.spaceMachinesMs ? { everyMs: Math.max(50, Number(overrides.spaceMachinesMs)) } : {}) });
  // Filament's own rows for an app's `filament` source (the Space Apps plan of 10-29, more reads): the board, the
  // project's chats and what each spent, its places.
  const filamentRows = createFilamentRows({
    tasksOf: (project) => (spaceStore.has(project) ? spaceStore.get(project).tasks : []),
    chainsOf: (project) => (memory.archive?.chainsForProject(project, { limit: 200, kinds: LISTED_KINDS }) || []).filter((c) => !c.meta?.archived),
    nameOf: (chain) => space.nameOf(chain),
    // An app's rows are one read every chat's agent reads: a chat whose words are none of theirs is named so in them.
    apart: (chain) => space.apart(chain),
    // The chats at work now: those holding a turn (sessionTurns, made further down; asked once Filament runs).
    working: () => new Set((sessionTurns.holders() || []).map((h) => memory.archive?.chainIdForKey?.(h.key)).filter(Boolean).map(String)),
    spendOf: usageOf,
    folderOf: projectFolder,
    placesOf: async (folder) => {
      const wt = await worktreesOf(folder);
      if (!wt.ok) throw new Error(wt.error || "not in a git repository");
      return fewAtOnce(wt.worktrees, (w) => readWorktree(w));
    },
  });
  const dashboards = createDashboardRunner({
    spaces: spaceStore,
    artifacts: artifactStore,
    folderOf: projectFolder,
    projectOfChain: space.projectOf,
    events,
    log,
    run: runSourceCommand,
    act: runActionCommand,
    // A button's second look (HarnessV4_Space_Plan S3b): the Reviewer, in the chat that made the version shown — as the
    // person asks, on the model they chose (the owner's word of 10-31).
    startLook: (o) => secondLook.start(o),
    // An agent's check of what a button did (S5d): the same Reviewer, after the run, and its end.
    checks: { start: (o) => secondLook.check(o), ended: (chain, agent) => secondLook.ended(chain, agent) },
    // The model the sheet shows first, and why; a check on one that cannot run is refused before the button runs —
    // judged as the model a name names, `agent/` and all, as the launch reads it (found by the review of 10-31).
    lookModel: (chain) => subagents.selfModel(chain, REVIEWER),
    modelProblem: (name) => subagentModelProblem(poolName(name)),
    // A connection's tools (S4a): a source reads one its server marks read-only, a button calls one from its sheet.
    tools: {
      read: (project, tool, signal) => spaceToolsNow().read(project, tool, signal),
      act: (project, tool, args, signal) => spaceToolsNow().act(project, tool, args, signal),
      check: (project, list) => spaceToolsNow().check(project, list),
      schema: (project, tool) => spaceToolsNow().schema(project, tool),
    },
    // Its buttons' runs, kept across a restart (the owner's of 10-29): `<dataDir>/app-runs/<name>/<id>.json`.
    runs: createAppRuns({ dir: join(dataDir, "app-runs"), kept: JOBS_KEPT, log, removeTree }),
    secrets: appSecrets,
    // More reads (10-29): an address with the app's secrets, Filament's own rows, and Python through the memory
    // engine's uv — else one on PATH. Never Filament's own port: its API lets this computer in.
    fetch: (f, o) => fetchSource(f, { ...o, port: selfPort }),
    filament: (project, what) => filamentRows(project, what),
    // Who pressed or paused, as another chat's agent reads it in a refusal: one `space.apart` says is "an untitled chat".
    apart: (chain) => space.apart(chain),
    uv: () => engineState(dataDir).uv || "uv",
    hooks: appHooks,
    base: selfBase,
  });
  // Pull from… (the Space Apps plan of 10-29, decision 7): a board's issues of Linear, GitHub or Jira, read through the
  // project's connector as an app's tool source is; a card moved back only on the person's word.
  const spacePulls = createPulls({ spaces: spaceStore, tools: () => spaceToolsNow(), events, log });
  // The agents' space tool reads the board as the Space draws it: with the cards its dashboards (S4c) and its pulls put
  // there.
  space.fed = (project) => {
    const fed = dashboards.feeds(project);
    const pulled = spacePulls.cards(project);
    return {
      tasks: [...fed.tasks, ...pulled.tasks.map((c) => ({ title: c.title, task: c.task, key: c.keyWords, line: c.line, column: c.column, stale: c.stale, pulled: true, state: c.state, sent: c.sent, moved: c.moved }))],
      counts: [...fed.counts, ...pulled.counts],
    };
  };
  // And reads them, reads one again, pauses one and presses a kept button as the page does (HarnessV4_AgentsSpace_Plan AS3).
  space.dashboards = dashboards;
  /**
   * The account a project's server signs in with, and those signed in at its address (S4b) — null for one that signs
   * in its own way: a server on this computer, or one carrying its own Authorization.
   * @param {string} project @param {string} name
   */
  const accountsOf = (project, name) => {
    const s = mcpServers ? mcpServers.serverFor(project, name) : null;
    if (!s?.ok || typeof s.spec.url !== "string" || ownAuthorization(s.spec.headers)) return null;
    const seen = mcpSignIns.stateOf(s.spec.url, s.spec.headers, s.spec.account);
    return { account: accountWords(s.spec.account), accounts: seen?.accounts?.length ? seen.accounts : [accountWords(s.spec.account)] };
  };
  // A draft an agent writes (HarnessV4_Space_Plan S5c) names a connection the project's chats have, on, and sends as the
  // account the project picks there; its sheet and the person's Send are the drafts' own.
  space.connection = (project, name) => {
    const s = mcpServers ? mcpServers.serverFor(project, name) : { ok: /** @type {const} */ (false), error: "Filament is still starting" };
    return s.ok ? { ok: true, account: accountsOf(project, name)?.account ?? "" } : s;
  };
  const spaceDrafts = createDrafts({
    spaces: spaceStore,
    tools: {
      sendable: (project, tool, account) => spaceToolsNow().sendable(project, tool, account),
      send: (project, tool, args, account, signal) => spaceToolsNow().send(project, tool, args, account, signal),
    },
    accounts: accountsOf,
    chatOf: (chainId) => {
      const row = chainHeadOf(chainId);
      return row ? { name: String(row.title || "an untitled chat") } : null;
    },
    log,
  });
  // A draft being sent is not an agent's to discard (HarnessV4_AgentsSpace_Plan AS2), as on the page.
  space.sending = (project, row) => spaceDrafts.sending(project, row);
  // The threads (app/threads.js; the owner's of 11-09 and 11-11), as the main agent's `thread` tool reaches them: a
  // linked chat it starts. The runner is built further down, with the sessions and the route a turn takes, so it is read
  // at each call. A harness chat starts them, a forked one too; a team's own chat does not.
  /** @type {ReturnType<typeof createThreads> | null} */
  let threads = null;
  /**
   * The threads on other machines (app/remote-threads.js), whose followers say what their leads wait on: made with the
   * threads, below; none is before.
   * @type {ReturnType<typeof createRemoteThreads> | null}
   */
  let remoteThreads = null;
  /**
   * The mode a chat set to `mode` runs in here (agent/turn.js `sessionMode`): another machine's agents' runs in Full
   * access as Edit while their device may not run without asking — and a thread it starts, on any machine, runs no
   * further than it does. @param {string} chainId @param {string | null} mode
   */
  const modeRuns = (chainId, mode) => {
    const device = mode === "auto" ? agentDeviceOf(chainId) : null;
    return device !== null && !heldGrant(devices.get(device), "unasked") ? "edit" : mode;
  };
  /** @type {import("./app/agent/thread-tool.js").ThreadDeps} */
  const thread = {
    start: (chainId, input, ctx) => {
      if (!threads) throw Object.assign(new Error("threads need Filament's archive"), { status: 503 });
      return threads.start(chainId, input, ctx);
    },
    starts: (chainId) => {
      const kind = chainHeadOf(chainId)?.kind;
      return (kind === "interactive" || kind === "fork") && threads?.offered(chainId) !== false;
    },
    theirDepth: (chainId) => threads?.theirDepth(chainId) ?? null,
    // A thread the person starts themselves, empty, in its lead's own folder (app/threads.js `child`).
    child: (chainId, input) => {
      if (!threads) throw Object.assign(new Error("threads need Filament's archive"), { status: 503 });
      return threads.child(chainId, input);
    },
    asks: (chainId, input) => threads?.asks(chainId, input) ?? null,
    refusal: async (chainId, input) => (threads ? threads.refusal(chainId, input) : null),
    machines: (chainId, input) => {
      if (!threads) throw Object.assign(new Error("threads need Filament's archive"), { status: 503 });
      return threads.machines(chainId, input);
    },
    move: (chainId, input) => moveOffers.offer(chainId, input),
    on: (chainId) => {
      try {
        return !deps.sessions || deps.sessions.effectiveOf(chainId)?.loop?.tools?.thread !== false;
      } catch {
        return true;
      }
    },
    // A start outside any turn (`filament threads start`, thread-tool.js `folderYesOf`): the chat's mode as its turn
    // reads it (turn.js `sessionMode`: its document over this machine's agentLoop), and what that mode and its rules
    // answer its agent's calls now (tools.js `judgedOutside`). A chat that cannot be read is refused.
    mode: (chainId) => {
      try {
        return deps.sessions ? modeRuns(chainId, permissionMode(loopConfig(config.get().agentLoop || {}, deps.sessions.effectiveOf(chainId)?.loop || null).permissions)) : null;
      } catch {
        return null;
      }
    },
    judge: (chainId, calls) => {
      try {
        if (!deps.sessions) return "refuse";
        const doc = deps.sessions.effectiveOf(chainId);
        const mode = permissionMode(modeRuns(chainId, permissionMode(loopConfig(config.get().agentLoop || {}, doc?.loop || null).permissions)));
        return judgedOutside(mode, doc, String(deps.sessions.launchInfo(chainId)?.cwd || ""), calls);
      } catch {
        return "refuse";
      }
    },
  };
  // Crafter chats (the owner's word of 10-27): /craft opens a chat of its own whose agent crafts a skill in the open,
  // with the `craft` tool beside its others. The store, the library, the sessions and the loopback turn are built
  // further down, so they are read at each call.
  const crafterChats = createCrafterChats({ store: () => skillStore, library: () => skillLibrary, archive: () => memory.archive, sessions: () => sessions, log });
  // The flows beside the chats, as the main agent's `flow` tool reaches them (HarnessV4_OneAgent_Plan OA3): a draft
  // after the person's /flow, an edit of a draft of its own, a read, the offer of Run as a flow under its reply (OA6) —
  // never a start. The runner and the sessions are built further down, so they are read at each call. A harness chat
  // draws flows, a forked one too; a flow box's own chat does not, nor a team's an older Filament made.
  /** @param {string} what */
  const noFlows = (what) => Object.assign(new Error(`${what} needs Filament's archive`), { status: 409 });
  /** @type {import("./app/agent/flow-tool.js").FlowDeps} */
  const flowTool = {
    draft: (chainId, input) => {
      if (!flowRunner) throw noFlows("a workflow");
      return flowRunner.draftBy(chainId, input);
    },
    edit: (chainId, input) => {
      if (!flowRunner) throw noFlows("a workflow");
      return flowRunner.editBy(chainId, input);
    },
    read: (chainId) => (flowRunner ? flowRunner.read(chainId) : "No workflow stands in this chat: workflows need Filament's archive."),
    // A flow the person started In place, which the main agent drives (OA4).
    act: (chainId, input) => {
      if (!flowRunner) throw noFlows("a workflow");
      return flowRunner.actBy(chainId, input);
    },
    // Run as a flow (OA6, OA-D14): marked on the person's turn that runs, once; the page hears it on the feed and draws
    // the button at the turn's end — the turn's row says it after.
    offer: (chainId) => {
      if (!flowRunner || !deps.sessions) throw noFlows("a workflow");
      const id = deps.sessions.offerFlowInTurn(chainId);
      events.publish("turns", { type: "flow-offer", chainId: id });
    },
    roster: () => (flowRunner ? flowRunner.roster() : { cards: [] }),
    fires: (chainId) => {
      const kind = chainHeadOf(chainId)?.kind;
      if (kind !== "interactive" && kind !== "fork") return false;
      const fb = memory.archive?.metaOf ? memory.archive.metaOf(chainId, ["flowBox"])?.flowBox : memory.archive?.getChain?.(chainId)?.meta?.flowBox;
      return !fb;
    },
    on: (chainId) => {
      try {
        return !deps.sessions || deps.sessions.effectiveOf(chainId)?.loop?.tools?.flow !== false;
      } catch {
        return true;
      }
    },
  };
  // Filament's own tools for a coding agent's session (HarnessV3-ACP AC4-2, AC4-5, AC6-3): memory's while its tools are
  // on, the task graph's in the session's own turns, its team's while it leads one, and Filament's agent and wait
  // for a plain chat whose session offers them (HarnessV4_Tasks E12 step 2) — a lead's naming its team's members, its
  // turn found by its session among the
  // turns that hold a door into the sub-agent registry. The graph runner, the sessions service and that registry are
  // built further down, so they are read at each call.
  // What they read of a chat's settings is a knob or two, at every tool round, every poll of its agents and every end
  // of a graph's task: the document in force (`resolveChainSettings`), never the Settings page's whole answer
  // (`settingsOf`). Null where the archive holds no such chat.
  const effectiveOf = (/** @type {string} */ chainId) => {
    if (!memory.archive) return null;
    const resolved = resolveChainSettings(memory.archive, config.get(), chainId);
    return resolved ? withMetaBacking(resolved, { agentCards, modelProblem: subagentModelProblem, cfg: config.get() }).effective : null;
  };
  /** What a chat's agent holds it to (core/meta-words.js `cardHold`). @param {string | null | undefined} chainId @param {string | null} tag @param {any} card */
  const holdOf = (chainId, tag, card) => cardHold(holdMetaOf(memory.archive, chainId), tag, card);
  /**
   * Parallelize tasks for a chat (the owner's of 11-09 and 11-16): the chat's own switch where it has one (its card's
   * Always accept in this chat, `subagents.parallelize`), else its orchestrator's ("one": one writer at a time,
   * core/meta-words.js `cardWriters`), else Settings › Experimental's for every chat. Read at each call.
   * @param {string | null | undefined} chainId @returns {boolean | "one"}
   */
  const parallelFor = (chainId) => {
    let eff = null;
    try {
      eff = chainId ? effectiveOf(String(chainId)) : null;
    } catch {}
    const own = eff?.subagents?.parallelize ?? null;
    if (own != null) return own === true;
    const tag = sessionMetaOf(eff);
    // Another machine's agents' chat never gains parallel-writer auto-consent through `model.meta`: only the person's
    // own local pick of an orchestrator enables `workers.parallelize` or `workers.oneWriter`.
    if (tag && (!chainId || agentDeviceOf(String(chainId)) === null)) {
      const card = agentCards.find(tag);
      const writers = cardWriters(card, holdOf(chainId, tag, card));
      if (writers) return writers;
    }
    return config.get().experimental?.parallelizeTasks === true;
  };
  // Parallelize tasks off for the chat: a sub-agent its agent launches that may change files waits on a card for the
  // person's yes (app/agent/held-launch.js, the owner's of 11-14). `overrides.holdWriters` false lets a test's launches
  // start with no card; a test of the card leaves it on.
  const holdsWritersNow = (/** @type {string | null | undefined} */ chainId) => overrides.holdWriters !== false && !parallelFor(chainId);
  /**
   * The device of another machine's agents that started a chat (`meta.agentDevice`, which a chat made from it, or forked
   * from it, keeps too; a sub-agent's is its session's): its id, null for a chat of this machine's person. A meta that
   * cannot be read is read as theirs, of a device none knows (`UNREAD_DEVICE`): what such a chat may not do, it does not
   * (the xf-words2 hunt's). @param {string} chainId @returns {string | null}
   */
  const agentDeviceOf = (chainId) => {
    try {
      const id = memory?.archive?.metaOf(chainId, ["agentDevice"])?.agentDevice;
      return typeof id === "string" ? id : null;
    } catch (/** @type {any} */ e) {
      log("warn", `remote: whether chat ${chainId} was started by another machine's agents could not be read (${e?.message || e}): it is taken as theirs`);
      return UNREAD_DEVICE;
    }
  };
  /** Whether the agents of the device `id` are none of the person's own machines' (devices.js `ownAgents`). @param {string | null} id  null: this machine's person */
  const notOwnAgents = (id) => id !== null && !ownDevice(id);
  const agentTurns = createAgentTurns();
  // What a coding agent that takes words only once a step ended hears mid-turn: the tail of Filament's next tool answer
  // to it (checkpoint.js "tool-answer"), owed by its turn (acp-turn.js) and taken by its next call (agent-tools.js).
  const toolTails = createToolTails();
  const agentTools = createAgentTools({
    memory,
    tails: toolTails,
    memoryToolsOn: () => memory.enabled() && config.get().memory?.autopilot?.tools !== false,
    graphs: () => deps.graphs ?? null,
    turns: agentTurns,
    subagents: () => deps.subagents ?? null,
    artifacts: artifactStore,
    port: selfPort,
    maxBytes: () => config.get().server.maxBodyBytes,
    space,
    thread,
    flow: flowTool,
    craft: crafterChats.tool,
    // The chats' browsers, made further down (AT-D7), and whether a chat's switch leaves its browser on now.
    browsers: () => deps.browsers ?? null,
    browserOn: (chainId) => {
      const doc = deps.sessions ? deps.sessions.effectiveOf(chainId) : null;
      return doc?.plugins?.browser === true && doc?.loop?.tools?.browser !== false;
    },
    // A harness chat's coding agent comes back to its chat later as the loop's does (x50), while the chat's switch is on.
    comeBackOn: (chainId) => {
      const doc = deps.sessions ? deps.sessions.effectiveOf(chainId) : null;
      return !!doc && doc?.loop?.tools?.come_back !== false;
    },
    // The same agent asks the person for a secret on its chat's card (t-secret-card), while the chat's switch is on.
    secrets: {
      asks: () => deps.secretAsks ?? null,
      on: (chainId) => {
        const doc = deps.sessions ? deps.sessions.effectiveOf(chainId) : null;
        return !!doc && doc?.loop?.tools?.secret !== false;
      },
    },
    // A coding agent's long commands (HarnessV4_Background_Plan E34): an end goes into the running turn through the
    // registry, made further down, so it is read at each end. One on another machine runs as this Filament's agents'
    // device kept there (the remote-agents plan's c-tools) — never from a chat another machine's agents started.
    commands: createBackgroundCommands({
      registry: () => deps.subagents ?? null,
      log,
      machines,
      agentsChat: (chainId) => agentDeviceOf(chainId) !== null,
      notOwn: (chainId) => notOwnAgents(agentDeviceOf(chainId)),
      visitorsChat: (chainId) => visitorOf(memory?.archive, chainId) !== null,
    }),
    // A chat's skills for its coding agent (HarnessV4_Skills_Plan S1-1, S1-3): its skills and plugins on, less those
    // the agent loads from its own folders — in the chat's folder and the one it works in (a sub-agent's worktree).
    skills: (chainId, upstreamId, cwd) => {
      let set;
      try {
        set = deps.sessions?.skillsOf(chainId, findUpstream(config.get(), upstreamId)) ?? null;
      } catch {
        return null;
      }
      if (!set) return null;
      const up = findUpstream(config.get(), upstreamId);
      return skillsForAgent(set, [...new Set([...agentSkillFolders(up, set.cwd), ...(cwd ? agentSkillFolders(up, cwd) : [])])]);
    },
    // A line of what is still open the agent dismissed with its envelope (the owner's of 11-09), made further down.
    dismiss: (chainId, ids) => stillOpen.dismiss(chainId, ids),
    // A coding agent's lsp tool (k14, TL-07): the servers kept warm for the loop's (made further down), and the chat as
    // its document says it at the call — its switch, its servers, its own and its plugins'. A document that cannot be
    // read gives none: the call is refused.
    lsp: {
      pool: () => deps.lspPool ?? null,
      at: (chainId) => {
        if (!deps.sessions) return null;
        try {
          return { on: deps.sessions.effectiveOf(chainId)?.loop?.tools?.lsp !== false, servers: deps.sessions.languageServersOf(chainId) };
        } catch {
          return null;
        }
      },
    },
    // What a chat's privacy settings redact from every answer of Filament's to its agent (k15, TL-16); it throws where
    // they cannot be read, and the call is refused.
    redactOf: (chainId) => deps.sessions?.redactorFor(chainId) ?? null,
    tailed: (chainId, text) => tailLogged(memory.archive, chainId, text),
    metaToolsOff: (chainId) => {
      const eff = effectiveOf(chainId);
      const tag = sessionMetaOf(eff);
      const card = tag ? agentCards.find(tag) : null;
      const { toolsOff, name = card?.name } = holdOf(chainId, tag, card);
      return toolsOff.length ? { name, toolsOff } : null;
    },
  });
  bridge.agentTools = agentTools;
  // What Filament's own hands answer an agent outside the MCP door goes through its chat's redaction (p19).
  bridge.redactOf = (chainId) => deps.sessions?.redactorFor(chainId) ?? null;
  // Seeding a new agent session from the archive instead of from the client's history: a hook rather than an import,
  // so the bridge works with memory off and both stay testable alone. Read-only: it never creates a chain, as the agent path archives no turns of its own.
  // Without the upstream's own budget, the seed takes half the window Filament knows for the agent's model (AC-R1).
  /** @type {(args: any, opts: any) => any} */
  const archivedSeed = (args, opts) => memory.archivedTranscript(args, { ...opts, window: contextWindowForModel(config.get(), args?.model) });
  bridge.archivedTranscript = archivedSeed;
  // Agent lifecycle → the operation log. Injected rather than imported, the same pattern as `memory.onJobEvent`, so the
  // bridges stay independent of the op log and keep working with observability off. `/api/acp/status` is a snapshot:
  // without this, "which agent asked for permission an hour ago and what did Filament decide" has no answer anywhere.
  const agentOp = (which) => (title, opts) =>
    ops.record("agent", title, { ...(opts || {}), detail: { bridge: which, ...(opts?.detail || {}) } });
  bridge.onOp = agentOp("acp");
  wireMemoryOps(memory, ops);
  // Filament's command line as an agent's shell runs it, with its data folder where that is not the one the command finds
  // by itself: the loop's Environment section names it, and a coding agent is told it as it connects.
  const cliLine = cliCommand({ dataDir: !dataDir || pathKey(dataDir) === pathKey(appDataDir({ dev: isCheckout() })) ? null : dataDir });
  const mcp = new McpToolServer({ bridge, log, tools: agentTools, cli: cliLine, redactOf: (chainId) => deps.sessions?.redactorFor(chainId) ?? null }); // Filament's toolset for agents: the hands when built-in tools are off, its own tools as each session has them
  // MCP tool calls -> the operation log. McpToolServer is constructed eagerly here, so a direct assignment works.
  mcp.onOp = (title, opts) => ops.record("tool", title, opts);
  // Memory as a service (HarnessV3-Memory M7-6): any agent's MCP client reaches the same brain on /mcp/memory.
  const memoryMcp = new MemoryMcp({ memory, config, log });
  memoryMcp.onOp = (title, opts) => ops.record("tool", title, opts);
  // Cursor through its official SDK: a second agent bridge with the same client-facing behaviour. The SDK itself is
  // optional and loaded on first use; a missing install is explained in words, never a crash.
  const sdkBridge = new CursorSdkBridge({
    log,
    stateFile: join(dataDir, "cursor-sdk-sessions.json"),
    loader: overrides.cursorSdkLoader || null,
    cli: cliLine,
  });
  // Codex over its own app-server (HarnessV3-ACP AC2-1). What Codex says of itself is kept beside what the ACP agents
  // declared, in the one profile store.
  const codexBridge = new CodexBridge({ log, stateFile: join(dataDir, "codex-sessions.json"), profiles: bridge.profiles, upstreams: () => config.get().upstreams || [] });
  // Where each Codex account ran before the folder it has now, whose threads and settings go along (app/codex-moved.js).
  codexBridge.threadsAt = (home) => codexThreads(join(home, "sessions"));
  /** @type {import("./app/codex-moved.js").CodexMoved["to"]} */
  let codexWentOn = {};
  try {
    codexWentOn = codexMovedOf(dataDir).to;
  } catch (/** @type {any} */ e) {
    log("warn", String(e?.message || e));
  }
  codexBridge.ranBefore = (up) => ranBeforeOf(dataDir, codexWentOn, up);
  codexBridge.goesOnWith(codexWentOn);
  // The sessions Filament runs in the coding agents, by the agent's own id: a chat one of them holds is a session
  // already, so the Import section passes it over (HarnessV4_Import_Plan IM-4).
  memory.agentSessionIds = () => {
    const ids = new Set();
    for (const b of [bridge, sdkBridge, codexBridge])
      for (const c of b.convs.values()) for (const id of [c?.sessionId, c?.agentId, c?.threadId]) if (typeof id === "string" && id) ids.add(id);
    return ids;
  };
  // Every bridge, not one: the app renders the same `acp` group for all of them, so a hook wired to only some is
  // a knob that silently does nothing for the rest. That has happened (`acp.catchUp`), and the
  // schema-presence test passed because the knob did exist.
  sdkBridge.archivedTranscript = archivedSeed;
  sdkBridge.onOp = agentOp("cursor-sdk");
  codexBridge.archivedTranscript = archivedSeed;
  codexBridge.onOp = agentOp("codex");
  // Filament's own tools reach every agent: Codex over the MCP server too, Cursor's SDK as its custom tools.
  sdkBridge.agentTools = agentTools;
  codexBridge.agentTools = agentTools;
  // Cursor's SDK calls Filament's own hands as its custom tools, outside the MCP door: their answers keep to the chat's
  // redaction as the door's do (p19). Codex reaches Filament's hands through the door alone.
  sdkBridge.redactOf = bridge.redactOf;
  // Cursor's SDK is given Filament's server holding the door alone, for its chat's servers' calls handed back (s6 g-time).
  mcp.contextFor = (token) => bridge.contextForMcpToken(token) || codexBridge.contextForMcpToken(token) || sdkBridge.contextForMcpToken(token);
  // A session's split of its agent's budget for its servers' tools, made as it opens (s6 g-agy: Antigravity's).
  bridge.toolSplitFor = (token) => mcp.splitFor(token);
  // What a session reads of its tools as it stands, weighed against what it first read (core/tools-read.js).
  bridge.toolsReadFor = (token, o) => mcp.readFor(token, o);
  // What the door reaches that a session's list does not hold, for its context (s6 g-door), an ACP agent's and Codex's.
  bridge.toolDoorFor = codexBridge.toolDoorFor = (door, token, at) => mcp.doorWords(door, token ?? null, at ?? null);
  // The admin routes that look across the agents (their status, a process killed, a conversation forgotten).
  const agentBridges = [bridge, codexBridge, sdkBridge];
  // Each coding agent's account and its plan's windows, as the agents say them (HarnessV3-ACP AC3-6): every bridge
  // hands what it heard to the one store, whose changes reach the open pages as `accounts`. One no longer configured
  // is let go of at start and on every save, as its profile is.
  const accounts = createAgentAccounts({ file: join(dataDir, "agent-accounts.json"), write: writeWhole, log });
  accounts.retain(config.get().upstreams || []);
  config.onChange((c) => accounts.retain(c.upstreams || []));
  // One signing in in a folder it has not taken yet (agent-logins.js `signsInAt`) is no account of the settings' yet.
  for (const b of agentBridges) b.onAccount = (upstreamId, report) => void (findUpstream(config.get(), upstreamId) && accounts.report(upstreamId, report));
  accounts.onChange((upstream) => events.publish("accounts", { type: "accounts", upstream }));
  // The one place that reads an upstream's type: everything downstream holds a Destination (core/ports.js) instead.
  const destinationFor = (u) => {
    if (!u) return null;
    if (u.type === "cursor-sdk") return cursorDestination(sdkBridge, u);
    if (u.type === "codex") return codexDestination(codexBridge, u);
    if (u.type === "acp") return acpDestination(bridge, u);
    if (u.type === "filament") return filamentDestination(u, { machines, inFlight: LENT_IN_FLIGHT });
    return u.type === "qoder" ? qoder.qoderDestination(u, { log }) : httpDestination(u);
  };
  const discover = (u, opts) => /** @type {NonNullable<ReturnType<typeof destinationFor>>} */ (destinationFor(u)).listModels(opts);
  const health = new HealthBoard({
    cooldownBaseMs: (config.get().rules.resilience?.cooldownBaseSeconds || 10) * 1000,
    cooldownMaxMs: (config.get().rules.resilience?.cooldownMaxSeconds || 300) * 1000,
  });
  // Every configuration change reaches its readers through the store, in this order: memory first (its reload reads the new config), then the stores' knobs, then the health board's cooldowns.
  config.onChange(() => {
    try {
      memory.reload();
    } catch (/** @type {any} */ e) {
      log("warn", `memory: reload failed: ${e.message}`);
    }
  });
  config.onChange((c) => {
    usage.configure(c.observability);
    ops.configure(c.observability);
    health.configure({
      cooldownBaseMs: (c.rules.resilience?.cooldownBaseSeconds || 10) * 1000,
      cooldownMaxMs: (c.rules.resilience?.cooldownMaxSeconds || 300) * 1000,
    });
  });
  const concurrency = new ConcurrencyGate();
  wireHealthOps(health, ops);
  /**
   * The hold that keeps an upstream from serving the model it is sent now: the whole provider held, else a hold of some of
   * its models apart that bounds that one (an agent whose plan meters its model groups apart). What `walledUntil` reads.
   * @param {string} id @param {string} model
   */
  const wallFor = (id, model) => health.wallOf(id, Date.now(), model);
  // A provider held as one that cannot serve this account (HarnessV3-TaskGraph-v2 TG2-D54) is let go by a fix: a change
  // of its upstream in Settings — its key, address or type, or switching it on — and, for a coding agent, its own word:
  // its plan's windows saying none is spent lift an out, and its saying it is signed in as another login than the one it
  // was held as — or signed in at all, where it was held signed out — lifts an account. Its saying the same login again
  // is no fix, and nor is its first word where it had said none: its adapter says whom it runs as in the background,
  // as its first turns run, often after the first has failed.
  /** What a fix of an upstream changes. @param {any} u */
  const servesShapeOf = (u) => JSON.stringify([u?.type || "", String(u?.baseUrl || "").replace(/\/+$/, ""), u?.apiKey || "", u?.enabled !== false, u?.acp?.home || ""]);
  let servesShapes = new Map((config.get().upstreams || []).map((/** @type {any} */ u) => [u.id, servesShapeOf(u)]));
  config.onChange((c) => {
    const next = new Map((c.upstreams || []).map((/** @type {any} */ u) => [u.id, servesShapeOf(u)]));
    for (const [id, shape] of next) {
      if (shape === servesShapes.get(id) || (!health.wallOf(id) && !health.heldApart(id).length)) continue;
      health.liftWall(id);
      health.liftApart(id);
      log("info", `health: ${id} changed in Settings — it is no longer held as one that cannot serve`);
    }
    servesShapes = next;
  });
  // What was found of another machine's models offline (adapters/providers/filament.js) is of the upstream as it stood:
  // removed, renamed, naming another machine or moved to another prefix, it is said offline no more.
  /** @param {any} c @param {any} u */
  const machineShapeOf = (c, u) => JSON.stringify([u.machine || "", prefixRouteOf(c, u.id)?.match || ""]);
  /** @param {any} c */
  const machineShapesOf = (c) => new Map((c.upstreams || []).filter(isMachineUpstream).map((/** @type {any} */ u) => [u.id, machineShapeOf(c, u)]));
  let machineShapes = machineShapesOf(config.get());
  config.onChange((c) => {
    const next = machineShapesOf(c);
    for (const [id, shape] of machineShapes) if (next.get(id) !== shape) forgetOffline(id);
    machineShapes = next;
  });
  accounts.onChange((upstream) => {
    const v = accounts.view(upstream);
    if (!v) return;
    // Models held apart (an agent's plan meters them apart) go as its windows say their group has room again.
    for (const h of health.heldApart(upstream)) {
      const its = modelGroups(v.windows).filter((g) => g.models.some((m) => h.models?.includes(m)));
      if (!its.length || its.some((g) => g.spent)) continue;
      health.liftApart(upstream, h.models);
      log("info", `health: ${upstream} said its plan's windows have room for ${h.models?.join(", ")} again — they are no longer held`);
    }
    const w = health.wallOf(upstream);
    if (!w) return;
    const lifts = w.kind === "out" ? v.windows.length > 0 && !v.spent : !!w.as && !!v.identity && !v.signedOut && !sameIdentity(w.as, v.identity);
    if (!lifts) return;
    health.liftWall(upstream, w.kind);
    log("info", `health: ${upstream} said ${w.kind === "out" ? "its plan's windows have room again" : w.as?.kind === "none" ? "it is signed in" : "it is signed in as another login"} — it is no longer held as one that cannot serve`);
  });

  const qoderLogins = new Map(); // nonce -> pending device login
  const liveAborts = new Map(); // request id -> the AbortController that can stop an in-flight request (Settings › Requests' Stop)
  // Alerts: thresholds that come to find you (failover, a degraded memory engine, a daily budget), said on every open
  // page as each comes, standing over Settings › Requests and on the tray card until dismissed. Deduplicated by key.
  /** @type {{ list: { id: string, at: string, kind: string, text: string }[], seen: Set<string> }} */
  const alerts = { list: [], seen: new Set() };
  const pushAlert = (kind, text, key) => {
    const k = key || `${kind}:${Date.now()}`;
    if (alerts.seen.has(k)) return;
    alerts.seen.add(k);
    ops.record("alert", text, {
      sub: kind,
      level: kind === "budget" || kind === "cache" ? "warn" : "info",
      detail: { alertKey: k },
    });
    if (alerts.seen.size > 600) alerts.seen = new Set([...alerts.seen].slice(-300));
    const alert = { id: k, at: new Date().toISOString(), kind, text: String(text).slice(0, ALERT_CHARS) };
    alerts.list.push(alert);
    events.publish("alerts", { type: "alert", alert });
    if (alerts.list.length > 100) alerts.list.shift();
    log("warn", `alert [${kind}]: ${text}`);
  };
  // The cache-churn watch: a client that resends a changing history re-caches nearly the whole conversation on every
  // request, and only the provider's columns show it (2026-09-27: 99 requests, 17.3M tokens re-written, $128). The
  // store's finish runs the watch before the record persists, so the verdict lands on the crossing request; the
  // alert carries it to the app.
  const churnWatch = createCacheChurnWatch({ onAlert: pushAlert });
  usage.setOnFinishRecord(churnWatch.note);

  const { keepKnownModels, cfgForModels, persistModelCache, windowForModel, discoveryOf, adopt: adoptModels, askAgent, listed, listedNames, ownNames, sameAs, typedAs, newModels, heldModels, modelCounts, keyedFor, labelsFor, noteAgentWindow, noteCodexOffers, noteOutputCeiling, close: closeModelCache } = createModelCache({
    dataDir,
    config,
    log,
    destinationFor,
    // A save's discovery answered: open pages re-read the list (Settings › Providers, the model picker).
    onDiscovered: (msg) => {
      events.publish("config", { type: "models-discovered", ...msg });
      modelBook.stale();
    },
  });
  codexBridge.onOffers = noteCodexOffers;
  const firstListings = new Map();
  /** @param {string} id */
  function firstListing(id) {
    const up = findUpstream(config.get(), id);
    if (!isAgentUpstream(up) || up.discoverModels === false || listed(id)?.count) return;
    if (!firstListings.has(id)) firstListings.set(id, askAgent(id).finally(() => firstListings.delete(id)));
    return firstListings.get(id);
  }
  // More than one account per coding agent (HarnessV3-ACP AC3-7): accounts added, renamed and removed, and signed in
  // and out in each agent's own way, in a terminal or on the agent's page; the open pages hear each change as
  // `accounts`. Where an agent doesn't say who it runs as itself — Codex and Cursor's SDK always do, an ACP agent as its
  // last start declared — its sign-in is read from its CLI or its files (a test hands in a stand-in, `signInOf`), from
  // the start on, and learnt from its turns and from the sessions its bridge opens for its models (`onSignIn`, below):
  // the picker offers it only while someone is signed in (the owner's of 10-30).
  const saysWho = (u) => (u.type === "acp" ? (bridge.profiles.all()[u.id]?.account ?? null) : true);
  const logins = createAgentLogins({
    config,
    wentOn: (id) => Object.values(codexWentOn).some((w) => w.ids.includes(id)),
    destinationFor,
    terminal,
    accounts,
    dataDir,
    adoptModels,
    askModels: askAgent,
    firstModels: (id) => {
      void firstListing(id)?.catch(() => log("warn", `models: could not get the first list for ${id}`));
    },
    publish: (upstream) => events.publish("accounts", { type: "accounts", upstream }),
    log,
    signInOf: overrides.signInOf || upstreamLogin,
    saysWho,
  });
  for (const b of agentBridges) b.onSignIn = (upstreamId, signedIn, said) => logins.turnSaid(upstreamId, signedIn, said);
  logins.refresh();
  // Settings → Coding agents (HarnessV3-ACP AC3-8): the agents Filament knows and ACP's registry's — read by the server,
  // kept with their icons under `<data dir>/agents` — installed in a terminal the person sees, connected, turned off,
  // updated and removed; the open pages hear each change as `coding-agents`, on the accounts' topic. Antigravity's
  // version and program come from Google's own release feed, read beside the registry (agy-feed.js). A test hands in a
  // stand-in for the registry's CDN, Google's feed and the makers' downloads (`registryFetch`).
  const agentsDir = join(dataDir, "agents");
  const agyFeed = createAgyFeed({ dir: agentsDir, fetch: overrides.registryFetch || globalThis.fetch, log });
  const registry = withAgyFeed(createRegistry({ dir: agentsDir, fetch: overrides.registryFetch || globalThis.fetch, log }), agyFeed);
  // The programs of the agents Filament checks offline are kept up to date by it (app/agent-updates.js): the folders of
  // an update's versions are kept through installs' deletes, read from the updater, made below.
  /** @type {ReturnType<typeof createAgentUpdates> | null} */
  let agentUpdates = null;
  const installs = createInstalls({ dir: join(agentsDir, "installed"), fetch: overrides.registryFetch || globalThis.fetch, log, kept: (id) => agentUpdates?.kept(id) ?? [] });
  // Antigravity's report of its plan's quota runs agy from a name of its own (agy-usage.js): one Filament downloaded in
  // its version's folder, the person's own in `<data dir>/agents/usage`, and what agy's updater put there stays where
  // Google's release feed says it is Google's own release. An upstream no longer configured takes its folder with it.
  const agyUsage = createAgyUsage({ dir: join(agentsDir, "usage"), downloaded: (command) => installs.downloaded(command), feed: agyFeed, log });
  bridge.agyUsage = agyUsage;
  void agyUsage.retain(config.get().upstreams || []);
  config.onChange((c) => void agyUsage.retain(c.upstreams || []));
  // Grok Build's report of its plan's usage runs grok as its command is, in the same folder of Filament's (grok-usage.js).
  bridge.grokUsage = createGrokUsage({ dir: join(agentsDir, "usage") });
  // Claude Code's own CLI, kept beside its adapter where this Filament's set pins one newer than the adapter's
  // (adapters/agents/claude-cli.js): installed once the start's sweep is done — while Filament keeps the agents' programs
  // up to date, as their updates go (Settings › Coding agents; a test runner's FILAMENT_AGENT_UPDATES=0) —, waited for by
  // a start of Claude Code, and named to each start of the adapter by the bridge.
  const claudeCli = createClaudeCli({
    dir: join(agentsDir, "claude-code-cli"),
    cli: () => (overrides.agentTested || ownTested)().agents["claude-code"]?.cli ?? null,
    adapter: claudeAdapterPackage(),
    download: (p, io) => installs.download(/** @type {any} */ (p), io),
    enabled: () => process.env.FILAMENT_AGENT_UPDATES !== "0" && config.get().codingAgents?.autoUpdate !== false,
    log,
    // Claude Code lists the models of the CLI it runs: each account's list, taken with the one before, is asked again.
    onInstalled: () => {
      for (const u of config.get().upstreams || []) {
        if (agentKey(u) !== "claude-code") continue;
        bridge.modelCache.delete(u.id);
        void askAgent(u.id).catch((/** @type {any} */ e) => log("warn", `models: ${u.id}'s list could not be asked for again (${e?.message || e})`));
      }
      events.publish("accounts", { type: "coding-agents", id: "claude-code" });
    },
  });
  bridge.claudeCli = claudeCli;
  const codingAgents = createCodingAgents({
    config,
    destinationFor,
    terminal,
    registry,
    installs,
    models: { askAgent, listed, discoveryOf },
    logins,
    profileOf: (id) => bridge.profiles.all()[id] || null,
    publish: (id) => events.publish("accounts", { type: "coding-agents", id }),
    log,
    updates: {
      of: (id) => agentUpdates?.of(id) ?? null,
      update: (id) => agentUpdates?.update(id) ?? Promise.resolve(),
      tested: (id) => agentUpdates?.tested(id) ?? null,
    },
    cliOf: (command, env) => {
      const v = claudeCli.view();
      if (!v) return null;
      return { version: v.version, installed: v.installed, installing: v.installing, failed: v.failed, runs: !!command && Object.keys(claudeCli.envFor(command, env)).length > 0, adapter: command ? adapterCli(command, claudeAdapterPackage()) : null };
    },
  });
  // A test hands in its own check (`agentCheck`), npm's stand-in (`registryFetch`) and the programs this Filament was
  // tested with (`agentTested`); its settings keep the looks off.
  agentUpdates = createAgentUpdates({
    dir: agentsDir,
    config,
    destinationFor,
    installs,
    registry,
    agents: codingAgents,
    check: overrides.agentCheck || checkProgram,
    fetch: overrides.registryFetch || globalThis.fetch,
    tested: overrides.agentTested || ownTested,
    filament: VERSION,
    publish: (id) => events.publish("accounts", { type: "coding-agents", id }),
    log,
    cliEnv: async (id, command) => (id === "claude-code" ? (await claudeCli.ready(), claudeCli.envFor(command, {})) : {}),
  });
  // Each start of an agent's program, heard by the updater: a version it moved to that fails to start is put back.
  for (const b of [bridge, codexBridge]) b.onStart = (upstreamId, start) => agentUpdates?.started(upstreamId, start);
  // The catalogue as the harness reads it, from the caches (a read never asks a provider): Get started's facts and the
  // count `start()` resolves for `--open` come from it (HarnessV3-Launch LD-D1, LD-D2).
  const catalogueNow = async () => (await aggregateModels(await cfgForModels(false), { discover })).models || [];
  // The models a sub-agent's launch reads (HarnessV4_Tasks E23): the picker's, folded once per change — a save, or a
  // provider's or an agent's list answering — never per launch.
  const modelBook = createModelBook({ config, rows: catalogueNow, labelsFor, log });
  config.onChange(() => modelBook.stale());
  config.onChange(() => remoteThreads?.agentsMoved());
  // Memory opens once Filament listens (`openMemory`, below).
  // Each request a session books moves its Spend on an open page at once (`spend`: the ledger as the settings document
  // says it), so a running turn's cost follows its model calls, not only its end. The ledger comes as it was written,
  // and the turn count from the chain's head: the chain is not read whole for it at every model call.
  // A team's chat books beside its main chat (team_v2_plan §5.3): the main chat's Spend counts it, so it is said again.
  /** @param {string} chainId @param {any} spend */
  const spendSaid = (chainId, spend) => {
    const a = memory.archive;
    events.publish("spend", { type: "spend", chainId, usage: usageOf({ meta: { spend }, turns: a?.chainHead(chainId)?.turns }, teamsSpendOf(a, chainId)) });
    try {
      const main = a?.mainOf?.(String(chainId));
      if (main) events.publish("spend", { type: "spend", chainId: main, usage: usageOf({ meta: { spend: /** @type {NonNullable<typeof a>} */ (a).metaOf(main, ["spend"])?.spend }, turns: /** @type {NonNullable<typeof a>} */ (a).chainHead(main)?.turns }, teamsSpendOf(a, main)) });
    } catch (e) {
      log("warn", `spend: the main chat of ${String(chainId).slice(0, 12)} was not told its team's spend (${String(/** @type {any} */ (e)?.message || e).slice(0, 120)})`);
    }
  };
  const finish = createFinish({ config, usage, health, liveAborts, pushAlert, log, memory, spent: spendSaid });
  // What a harness chat's coding agent spent between turns, which no turn showed, left as the chat is let go of past
  // its keep limit: booked on the chat's spend, under its last turn.
  bridge.onSpentLeft = createLeftSpend({ config, usage, memory, log, spent: spendSaid });
  // The models an account's API key offers beyond Claude Code's own list are kept with its model list: a bridge started
  // afresh starts a turn on one in a process of its own before it has listed anything (acp/bridge.js `#keyedOf`).
  bridge.keyedOf = keyedFor;
  // And so is the list Claude Code gave itself: a bridge started afresh reads from it whether a name typed on the card
  // is one Claude Code lists, which runs where every listed model does (acp/bridge.js `#customModel`).
  bridge.listedOf = ownNames;
  bridge.labelsOf = labelsFor;

  // Upstreams (wireApi = auto) whose Responses endpoint served a request their Chat Completions endpoint refused, by
  // id — the server has no Chat Completions —, or by id and model (`wireApiKey`) — the model asked for Responses:
  // remembered until that upstream's address, type or wire API changes (BUG-02 — a corrected URL must get its Chat
  // Completions tried again), or a restart.
  const wireApiDetected = new Map();
  // Models that refused memory's tools (HarnessV3-AtHome AH-D1), by upstream and the model name it was sent: a request
  // that carries no tools of its own is offered none of memory's on them. Forgotten the same way.
  /** @type {Map<string, { status: number, at: string }>} */
  const toolsRefused = new Map();
  /** What a remembered detection depends on. @param {any} u */
  const wireShapeOf = (u) => JSON.stringify([u?.type || "", String(u?.baseUrl || "").replace(/\/+$/, ""), u?.wireApi || "auto"]);
  let wireShapes = new Map((config.get().upstreams || []).map((/** @type {any} */ u) => [u.id, wireShapeOf(u)]));
  config.onChange((c) => {
    const next = new Map((c.upstreams || []).map((/** @type {any} */ u) => [u.id, wireShapeOf(u)]));
    for (const key of [...wireApiDetected.keys()]) {
      const id = key.split("\0")[0];
      if (next.get(id) === wireShapes.get(id)) continue;
      wireApiDetected.delete(key);
      log("info", `wire API: ${id}'s address, type or wire API changed — its Chat Completions endpoint will be tried again`);
    }
    for (const key of [...toolsRefused.keys()]) {
      const id = key.split("\0")[0];
      if (next.get(id) === wireShapes.get(id)) continue;
      toolsRefused.delete(key);
      log("info", `memory: ${id}'s address, type or wire API changed — ${key.split("\0")[1]} is offered memory's tools again`);
    }
    wireShapes = next;
  });
  /** Its setting; on `auto`, what was detected for it or its model, else its first (core/routing.js `autoWireApi`). */
  const wireApiFor = (u, model = "") => {
    const s = u?.wireApi || "auto";
    if (s !== "auto") return s === "responses" ? "responses" : "chat-completions";
    return wireApiDetected.get(u?.id) === "responses" || (model && wireApiDetected.get(wireApiKey(u?.id, model)) === "responses")
      ? "responses"
      : autoWireApi(u);
  };

  // One turn at a time in a harness chat (HarnessV3 Step 3 D12): the lock the sessions service takes around a harness
  // turn and a chat's move around the move. In memory only — it guards live traffic, not stored state.
  const sessionTurns = new SessionTurns({ log, labelOf: holderLabel });
  /**
   * The Space's syncs (proposal_ux §4.14), built below with the route a turn takes; a lane that waits for its chat's
   * turn to end goes as the turn lock lets go of it.
   * @type {import("./app/space-sync.js").SpaceSyncRunner | null}
   */
  let spaceSync = null;
  /**
   * What happened in a project's Space, filling itself (HarnessV4_Space_Plan SG-D4): built below; a chat's turn that
   * ends has its project's places read and Filament's own lines written.
   * @type {import("./app/space-news.js").SpaceNews | null}
   */
  let spaceNews = null;
  /**
   * A result handed on to a main chat's agent (app/result-delivery.js), built below with the route a turn takes: one
   * that waits for its main chat goes as that chat's turn lets go.
   * @type {import("./app/result-delivery.js").ResultDelivery | null}
   */
  let handOn = null;
  /**
   * The flows beside a chat (HarnessV4_Flow_Plan F3; HarnessV4_OneAgent_Plan OA3), built below with the route a turn
   * takes: the main agent's flow tool and the sessions service's /flow reach it.
   * @type {import("./app/flow-runner.js").FlowRunner | null}
   */
  let flowRunner = null;
  /**
   * The Spaces' routines (HarnessV4_Space_Plan S6), built below with the route a turn takes: a routine's run is a chat of
   * its own, whose end its turn letting go says.
   * @type {import("./app/routines.js").Routines | null}
   */
  let routines = null;
  /**
   * What Filament's own events wake (the plan of 11-11, its w2), built below with the routines: a chat's turn that ends,
   * its graph kept, a question waiting, a command failed, a sub-agent's end — each to the watchers that pick it.
   * @type {import("./app/watchers/events.js").WatchEvents | null}
   */
  let watchEvents = null;
  /**
   * The watchers that ask a connection's tool (the plan of 11-11, its w4), built below with the routines, whose every
   * arm they follow. @type {import("./app/watchers/connection.js").ConnectionWatch | null}
   */
  let connectionWatch = null;
  /** The watchers of a branch's commits (its w3), built and following the routines as those of a connection do. @type {import("./app/watchers/commits.js").CommitWatch | null} */
  let commitWatch = null;
  /** The watchers of a folder's files (v2-a), built and following the routines as those of a branch do. @type {import("./app/watchers/files.js").FileWatch | null} */
  let fileWatch = null;
  /** The watchers fed by a program of their project (v2-c), built and following the routines as those of a connection do. @type {import("./app/watchers/script.js").ScriptWatch | null} */
  let scriptWatch = null;
  /** The watchers a program posts to (its v2-b), built and following the routines as those of a connection do. @type {import("./app/watchers/webhook.js").WebhookWatch | null} */
  let webhookWatch = null;
  /**
   * What a watcher writes to the chat it watches (its w6), built below with the routines: into that chat's running
   * turn, as a turn of Filament's own, or kept until it lets go. @type {import("./app/watchers/guidance.js").Guiding | null}
   */
  let guidance = null;
  /**
   * An app's asks run here (the owner's of 11-04), built below: an ask's run is a chat whose end its turn letting go says.
   * @type {import("./app/space-asks.js").SpaceAsks | null}
   */
  let spaceAsks = null;
  /**
   * The chat each turn holding the lock is of, by its key, kept while it holds (the review of 11-09): the lock knows a
   * turn by the chat's key alone, and a chat deleted mid-turn has no row left to read its id from (`chatsAtWork`).
   * @type {Map<string, string>}
   */
  const turnChats = new Map();
  /** A shared turn can outlive both its own chat and the set's owner. @type {Map<string, string>} */
  const turnSets = new Map();
  /** A turn took a chat: the start's hold on it goes (`heldAtStart`). Set once the hold stands, below; none is before. */
  let turnTook = (/** @type {string} */ _chainId) => {};
  /**
   * A turn of a chat took or let go of it: the threads its lead waits on, and those it waits on itself, said again
   * (sessions/service.js `threadsWaited`), and its lead's work stretch weighed again. Set once the sessions stand, below;
   * none is before.
   */
  let threadWaitsMoved = (/** @type {string} */ _chainId) => {};
  /**
   * What a chat waits on of its threads moved by no turn — the person archived it or brought it back, stopped it, or
   * detached a thread from it —: said again, and its work stretch weighed again. Set once the sessions stand, below;
   * none is before.
   */
  let waitsMoved = (/** @type {string} */ _chainId) => {};
  sessionTurns.onHolder = (key, holder) => {
    const chainId = memory.archive?.chainIdForKey?.(key);
    const of = chainId || turnChats.get(key);
    if (holder && chainId) {
      turnChats.set(key, chainId);
      const set = memory.archive?.worktreeSetOf(chainId);
      if (set) turnSets.set(key, set);
    }
    if (holder && chainId) turnTook(chainId);
    else if (!holder) {
      turnChats.delete(key);
      turnSets.delete(key);
      // A deleted chat's fork its own turn kept goes as that turn ends.
      if (of) void dropForks([of], { busy: true });
    }
    // A chat deleted mid-turn has no row to name it: a routine's run in it ends all the same, as its chat is gone,
    // and the watchers held back on it look again.
    if (!chainId && !holder && of) routines?.released(of);
    if (!chainId && !holder && of) guidance?.released(of);
    if (!chainId) return;
    if (!holder) spaceSync?.released(chainId);
    if (!holder) spaceNews?.ended(chainId);
    if (!holder) handOn?.released(chainId);
    if (!holder) routines?.released(chainId);
    // A guidance turn in it is over, and a watcher's guidance that waited for it goes.
    if (!holder) guidance?.released(chainId);
    if (!holder) spaceAsks?.released(chainId);
    // A thread's first reply its starter asked for (`notify`) goes as its brief's turn lets go.
    if (!holder) threads?.released(chainId);
    // The `turns` topic (Facade D11): every holder change, whatever session it is, with the chat's id — the events feed
    // carries it beside records and ops, for the sidebar and the chat a page shows. The lock's key is the chain KEY; a
    // session with no chain yet has no id to name, so its holder changes go unsaid.
    events.publish("turns", { type: "turn", chainId, holder });
    threadWaitsMoved(chainId);
  };
  // A client's chat ends a turn (memory's word: no lock holds a client's chat): its project's What happened reads it,
  // and the `turns` topic says it as a lock letting go says it, with no holder — the sidebar reads its list again, and a
  // chat the page keeps but does not show is marked unseen. The turn's number, and whether its end failed, go to What
  // happened: the end of a request that failed, then of the retry that went on with its turn, is one turn there. The page
  // reads the chat again at each. A chat a lock holds meanwhile (a move) has its end said as that lock lets go of it.
  memory.onClientTurnEnded = (/** @type {string} */ chainId, /** @type {number | null} */ turn, /** @type {boolean} */ failed) => {
    const key = chainHeadOf(chainId)?.key;
    if (key && sessionTurns.holder(key)) return;
    spaceNews?.ended(chainId, turn, failed);
    // Its watchers hear it, as a harness chat's turn (the plan of 11-11): no rounds of Filament's, so no files.
    watchEvents?.turnEnded(chainId, { turn, failed });
    mcpEvents.turnEnded(chainId, { turn, failed });
    events.publish("turns", { type: "turn", chainId, holder: null });
    threadWaitsMoved(chainId);
  };
  // Chats named by the side model (Settings › Experimental, the owner's of 11-05): a turn's reply archived, for every
  // client and engine, its chat named once where Filament named it from its first message; the name on the `turns`
  // topic, for the sidebar and the header.
  const chatNamer = createChatNamer({ config: config.get, memory: () => memory, publish: (msg) => events.publish("turns", msg), log });
  memory.onMessageSent = (/** @type {{ chainId: string }} */ t) => {
    chatNamer.messageSent(t);
    threads?.messageSent(t.chainId);
  };
  memory.onTurnFinished = (/** @type {{ chainId: string }} */ t) => chatNamer.turnFinished(t);
  // A coding agent's own turns (HarnessV3-ACP AC3-9): a cycle Claude begins by itself on a harness chat's session is
  // asked for as a turn of that chat, through Filament's own door.
  // A question a turn of the chat paused on that ends with no answer's turn is said on the sessions' feed (`question-over`).
  wireOwnTurns(bridge, {
    base: selfBase,
    log,
    sessionTurns,
    chainKeyOf: (id) => memory.archive?.chainHead(id)?.key || null,
    questionOver: (chainId, fn) => events.subscribe("compactions", (e) => void (e?.type === "question-over" && e.chainId === chainId && fn())),
    moveOver: (chainId) =>
      new Promise((over) => {
        const look = () => {
          if (chatOwners.awayOf(chainId)?.standing === "held") return;
          off();
          over();
        };
        const off = events.subscribe("turns", (e) => void (e?.type === "chat-owner" && look()));
        look();
      }),
  });
  // Claude's tasks while they run (HarnessV3-FailurePoints §5.1 item 2): they ride the events feed at most once each
  // TASKS_FEED_MS, the newest list always (`tasksOnFeed`) — `turns`, with the chat's id, as its commands do: the harness
  // page hears them there, whoever holds the chat, on the one stream it holds (HarnessV3-Responsiveness R3) — and the
  // newest list is kept for the transcript, which a page that opens the chat later reads.
  /** @type {Map<string, import("./adapters/agents/acp/bridge.js").AgentTask[]>} */
  const agentTasks = new Map();
  /** The session each chat's list is of: only that session reaches its tasks by their ids. @type {Map<string, string>} */
  const agentTaskSessions = new Map();
  /** A chat's list gained or lost a task: set once its idle check-in stands, below. */
  let agentTasksMoved = (/** @type {string} */ _chainId) => {};
  /** The upstream whose session runs each chat's list, where its bridge says. @type {Map<string, string>} */
  const agentTaskUpstreams = new Map();
  /** How often, at most, a chat's task list reaches the events feed: a running task's progress moves it at every step. */
  const TASKS_FEED_MS = 500;
  /**
   * Each chat whose list went out in the last TASKS_FEED_MS: the newest list said since, which goes at that window's end.
   * @type {Map<string, { next: any }>}
   */
  const tasksHeld = new Map();
  /**
   * A chat's task list onto the events feed, as a sub-agent's progress goes (subagents.js `progressed`): at once where
   * none went out in the last TASKS_FEED_MS, else at that window's end, as the list stands then — a busy agent's tasks
   * say one list each TASKS_FEED_MS, and the newest always goes.
   * @param {string} chain @param {any} msg
   */
  const tasksOnFeed = (chain, msg) => {
    const open = tasksHeld.get(chain);
    if (open) return void (open.next = msg);
    events.publish("turns", msg);
    /** @type {{ next: any }} */
    const held = { next: null };
    tasksHeld.set(chain, held);
    const end = () => {
      if (!held.next) return void tasksHeld.delete(chain);
      events.publish("turns", held.next);
      held.next = null;
      setTimeout(end, TASKS_FEED_MS).unref?.();
    };
    setTimeout(end, TASKS_FEED_MS).unref?.();
  };
  bridge.onTasks = ({ chain, sessionId, upstream = null, tasks }) => {
    // A session's empty list ends its own: the list of another session of the chat — one on another account, the one a
    // fresh start opened — stands (the review of cb2d2d1f0: the session before's last word cleared the live tasks of
    // the one after it).
    const runs = agentTaskSessions.get(chain);
    if (!tasks.length && runs && runs !== sessionId) return;
    const ids = (/** @type {readonly { id: string }[]} */ list) => list.map((t) => t.id).join("\n");
    const moved = ids(agentTasks.get(chain) || []) !== ids(tasks);
    if (tasks.length) agentTasks.set(chain, tasks);
    else agentTasks.delete(chain);
    if (tasks.length) agentTaskSessions.set(chain, sessionId);
    else agentTaskSessions.delete(chain);
    if (tasks.length && upstream) agentTaskUpstreams.set(chain, upstream);
    else agentTaskUpstreams.delete(chain);
    tasksOnFeed(chain, { type: "agent-tasks", chainId: chain, sessionId, tasks });
    if (moved) agentTasksMoved(chain);
  };
  // Which harness tab writes each session (HarnessV3-FixRound decision 22): every change rides the events feed, where
  // each page hears whether it writes the session it shows or follows it.
  const sessionWriters = new SessionWriters({ log });
  sessionWriters.onChange = (chainId, tab, where) => events.publish("writers", { type: "writer", chainId, tab, where });
  // A settings change rides the events feed (`settings`), which every page holds (HarnessV3-Responsiveness R3). It
  // says the document's new hash, so a page that holds it already (the one that wrote it) does not read it again
  // (BUG-10 P9).
  // Each page of claim changes rides the events feed too (`claims`, HarnessV3-Memory M7-D36): a page reads again only
  // what changed, on the stream it holds already.
  memory.onClaims = (msg) => events.publish("claims", msg);
  memory.watchClaims(() => memorySync.moved());
  memory.onProject = () => memorySync.look();
  // Where memory's engine stands rides the feed too (`engine`, AH-D2): the app's memory
  // widget follow an install as it goes. An install nobody pressed for that fails is an alert.
  memory.onEngine = (now) => events.publish("engine", { type: "engine", engine: now });
  memory.onAlert = pushAlert;
  /** The person brought a chat back from the archive: the start's hold on it goes (`heldAtStart`). Set once the hold stands, below; none is before. */
  let unarchived = (/** @type {string} */ _chainId) => {};
  /**
   * A chat's settings written while its turn runs: a change of its model or effort is weighed against what the turn
   * runs on (sessions/service.js `weighSwitch`). Set once the sessions exist, below; none is before.
   */
  let switchWeigh = (/** @type {string} */ _chainId) => {};
  /**
   * A thread archived or brought back, however it was (app/thread-archive.js): its folder put away or made again. Made
   * below, with the threads; none is before.
   * @type {ReturnType<typeof createThreadArchive> | null}
   */
  let threadArchive = null;
  /** @type {ReturnType<typeof createThreadViews> | null} */
  let threadViews = null;
  // A chat's settings written: the feed's `settings` word (above), which says too whether the write put the chat in the
  // archive or brought it back (`archived`, `unarchived`) — a page's chats that name it among their threads hold it so
  // at once (ui/harness/app.js `threadArchivedNow`) —, or moved its unread mark (`unread`), and the thread's folder put away or made again.
  memory.onSessionEvent = (chainId, payload) => {
    if (payload?.type !== "settings") return;
    const moved = { ...(payload.archived ? { archived: true } : payload.unarchived ? { unarchived: true } : {}), ...("unread" in payload ? { unread: payload.unread } : {}) };
    events.publish("settings", { type: "settings", chainId, hash: resolveChainSettings(/** @type {NonNullable<typeof memory.archive>} */ (memory.archive), config.get(), chainId)?.hash || null, ...moved });
    switchWeigh(chainId);
    remoteThreads?.agentsMoved();
    // A thread on another machine archived or brought back here: its chat there with it (app/remote-threads.js).
    if (payload.archived) {
      threadViews?.archived(chainId);
      threadArchive?.archived(chainId);
      remoteThreads?.archived(chainId);
    }
    if (payload.unarchived) {
      unarchived(chainId);
      threadArchive?.unarchived(chainId);
      remoteThreads?.unarchived(chainId);
    }
    // An archived chat waits on no thread: nothing of it goes on by itself (sessions/service.js `notByItself`).
    if (payload.archived) sessions.cutLetGo(chainId, "The chat was stopped or archived.");
    if (payload.archived || payload.unarchived) waitsMoved(chainId);
  };
  // The sessions list moved by no turn nor a chat's settings — a chat deleted, moved or forked, a project's change, an
  // import —: each page's left bar reads again the chats it names, or the whole list where it names none.
  memory.onListMoved = (/** @type {string[] | null} */ chains) => events.publish("turns", { type: "sessions-moved", chainIds: chains });
  // A thread detached, by Detach or as it or its lead moved to another project: its lead waits on it no more, and a
  // thread on another machine has its chat there archived (app/remote-threads.js).
  memory.onThreadDetached = ({ id, lead }) => {
    waitsMoved(lead);
    remoteThreads?.detached(id);
  };
  // Sub-agents (HarnessV3 §15 item 86): one registry for the process — agent turns launch from it, the harness and
  // /subagent launch into it, and a sub-agent's own request is served against it. It reads the sessions it serves
  // through a context bound below, once the sessions service exists.
  const subagents = createSubagentRegistry({ config: config.get, log, events, runs, liveWords, selfBase, cli: cliLine, dataDir, wakeClock: /** @type {any} */ (overrides.wakeClock) });
  /** Bound once `sessions` is created below so periodic memory censuses report session cache counts too. @type {any} */
  let sessionsForCensus = null;
  // Its memory's census each minute to the desktop app, which keeps it in its memory log (services/memory-log.js); none
  // where Filament runs under no app.
  const stopCensus = postCensus(/** @type {any} */ (process).parentPort, () =>
    censusOf({ runs, subagents, usage, sessions: sessionsForCensus, results, archive: memory.archive, staticFiles: staticMemory, copies: textCopies }),
  );
  // The copies its helpers and checks take name this data folder on their records: Filament's footprint in a repository
  // tells its own copies from another Filament's by it (the footprint plan).
  setCopiesHome(dataDir);
  // Filament's footprint in a repository (the footprint plan): one for the process — Space › places' line and its Clean
  // up read it (http/admin/git.js), and what is still open in a chat says its copies' disk as its reads measured it.
  const footprint = createFootprint({
    home: String(dataDir || ""),
    subagents,
    archive: () => memory.archive ?? null,
    backups: () => memory.backups?.heldSince?.() ?? null,
    routines: () => (spaceStore.routinesAll?.() || []).map(({ project, r }) => ({ title: r.title, folder: projectFolder(project) })),
    log,
  });
  /** The projects' folders; none where the archive could not be read, said. @returns {string[]} */
  const projectFolders = () => {
    try {
      return (memory.archive?.projects() || []).map((/** @type {{ cwd: string }} */ p) => String(p.cwd || "")).filter(Boolean);
    } catch (/** @type {any} */ e) {
      log("warn", `git: the projects' folders could not be read (${e?.message || e})`);
      return [];
    }
  };
  /**
   * The folders of the projects being deleted now. A project's delete takes its row before its chats' delete is heard
   * (memory's `deleteProject`, then `onSessionsDeleted`), so its folder is noted first: the repository its chats' forks
   * and helpers' copies are in, which no project names once its row is gone (the owner's of 11-09, its review).
   * @type {Set<string>}
   */
  const goingFolders = new Set();
  const deleteProject = memory.deleteProject.bind(memory);
  memory.deleteProject = async (/** @type {string} */ projectId) => {
    let cwd = "";
    try {
      cwd = String(memory.archive?.getProject?.(projectId)?.cwd || "");
    } catch {}
    if (cwd) goingFolders.add(cwd);
    try {
      return await deleteProject(projectId);
    } finally {
      goingFolders.delete(cwd);
    }
  };
  /**
   * Every folder Filament knows a chat of — the projects', those of the projects being deleted, and the folders its
   * sub-agents work from —: where its copies are swept as it starts, and where a deleted chat's helpers' copies and
   * refs, and its forks, are looked for (the owner's of 11-09).
   * @returns {string[]}
   */
  const knownFolders = () => [...new Set([...projectFolders(), ...goingFolders, ...subagents.folders()])];
  /**
   * The chats at work now: a turn holding the lock — a deleted one's too, which its row no longer names (`turnChats`) —,
   * a sub-agent working, a coding agent's own agents.
   */
  const chatsAtWork = () =>
    new Set([
      ...(sessionTurns.holders() || []).map((h) => memory.archive?.chainIdForKey?.(h.key) || turnChats.get(h.key)).filter(Boolean).map(String),
      ...(subagents.atWork?.() || []),
      ...[...agentTasks].filter(([, tasks]) => tasks.some((t) => AGENT_WORK.has(t.kind))).map(([chain]) => String(chain)),
    ]);
  /** @param {string} owner @param {string} root @param {string} id */
  const checkoutUsers = (owner, root, id) => {
    const users = new Set(subagents.usingSet(id));
    for (const [key, chat] of turnChats) if (turnSets.get(key) === id) users.add(chat);
    if (chatsAtWork().has(owner)) users.add(owner);
    const key = normalizeCwd(root);
    for (const [chat, list] of runningShells()) {
      if (list.some((s) => !s.machine && (normalizeCwd(s.cwd) === key || normalizeCwd(s.cwd).startsWith(key + "/")))) users.add(chat);
    }
    return users;
  };
  const worktreeSets = () => {
    const archive = memory.archive;
    if (!archive) throw new Error("Worktree sets need the memory archive.");
    return createWorktreeSets({
      config, memory: { archive },
      inUse(owner, root, id) {
        if (draining || memory.archive !== archive) throw new Error("The archive is closing.");
        if (checkoutUsers(owner, root, id).size) return "A chat uses this worktree set.";
        return archive.worktreeSetUse(root, owner, LISTED_KINDS);
      },
    });
  };
  /**
   * The deleted chats whose forks stayed only because the chat was still at work as it was deleted: each tried again as
   * that work ends — its turn letting go, a sub-agent of its ending (the review of 11-09). @type {Set<string>}
   */
  const forksBusy = new Set();
  /** @type {Set<string>} */
  const setsBusy = new Set();
  /** The forks' removals, one after another: two never move one fork at once. */
  let forksDropping = Promise.resolve();
  /**
   * The forks' worktrees of deleted chats go (fork.js `dropForksOf`), what they held kept on a ref first — never one
   * whose folder a chat at work, a project or another chat uses; one its own chat's work alone keeps is noted
   * (`forksBusy`). `busy`: only those of the chats noted so, asked once the removals under way end — a turn ending as
   * its fork's delete is still read is heard. Failures logged.
   * @param {string[]} ids @param {{ busy?: boolean }} [o]
   */
  const dropForks = (ids, { busy = false } = {}) =>
    (forksDropping = forksDropping
      .then(async () => {
        if (busy && ids.some((id) => setsBusy.has(id))) await archiveChildren();
        const now = busy ? ids.filter((id) => forksBusy.has(id)) : ids;
        if (!now.length) return;
        const r = await dropForksOf(now, { folders: knownFolders(), log, chatsIn: (paths) => memory.chatsIn(paths), projects: projectFolders, atWork: chatsAtWork });
        for (const id of now) forksBusy.delete(id);
        for (const s of r.stayed) if (s.busy) forksBusy.add(s.chain);
      })
      .catch((/** @type {any} */ e) => log("warn", `forks: the forks of deleted chats could not be let go (${e?.message || e})`)));
  events.subscribe("subagents", (/** @type {any} */ e) => {
    if (e?.type === "subagent" && e.status !== "running" && e.chainId) void dropForks([String(e.chainId)], { busy: true });
  });
  /** A deletion can leave a running worker or a shared fork behind. Their last release tries again. */
  async function archiveChildren() {
    const archive = memory.archive;
    if (!archive || draining) return;
    setsBusy.clear();
    const children = archive.retiringWorktreeSets().filter((s) => s.parentSet && s.branch && s.phase === "ready");
    const sets = worktreeSets();
    // Each child appends its name to the parent's path. Release descendants first.
    for (const child of children.sort((a, b) => b.root.length - a.root.length)) {
      if (archive !== memory.archive || draining) return;
      if (archive.hasChain(child.owner) || archive.worktreeSets(child.id)[0]?.version !== child.version) continue;
      const users = checkoutUsers(child.owner, child.root, child.id);
      for (const id of users) setsBusy.add(id);
      if (users.size || archive.worktreeSetUse(child.root, child.owner, LISTED_KINDS)) continue;
      try {
        await sets.archive(child.id);
      } catch (/** @type {any} */ e) {
        if (!draining && archive === memory.archive && archive.worktreeSets(child.id)[0]?.version === child.version) {
          archive.finishWorktreeRetirement(child.id);
        }
        log("warn", `worktrees: kept ${child.root} (${e?.message || e})`);
      }
    }
  }
  // A chat deleted — with the teams beside it, or with its project — takes what the registry keeps for it (SUB-6), the
  // changes its turns kept on disk, and what the coding agents' bridge keeps for it: its sessions, and what they spent
  // between turns that no turn showed.
  // Its background commands stop, and its come-back goes: nothing is left running for a chat that is gone — nor its idle
  // wake's check-in, armed (the bug hunt of 11-08). What its helpers kept in the repositories goes (the registry's
  // `forgetChat`), and so do its forks' worktrees, what they held kept on a ref first — never one whose folder a chat at
  // work, a project or another chat uses (the owner's of 11-09); one that stays is tried again as Filament starts, and as
  // its chat's work ends where only that kept it. A thread on another machine deleted here has its chat there archived,
  // and its holds on what came back let go (app/remote-threads.js `gone`); one whose lead was deleted, and which stays,
  // is detached from it, as a detach does: nothing reads its letters now (`detached`, rt5's second read).
  memory.onSessionsDeleted = (/** @type {string[]} */ ids, /** @type {{ remoteThreads?: { id: string, thread: any }[], orphaned?: string[] }} */ { remoteThreads: far = [], orphaned = [] } = {}) => {
    if (far.length) remoteThreads?.gone(far);
    for (const id of orphaned) remoteThreads?.detached(id, "its lead here was deleted");
    const releases = [];
    for (const id of ids) {
      void changesKept.turns.purge(id);
      releases.push(subagents.forgetChat(id));
      bridge.chatGone(id);
      idleWake.cancel(id);
      releases.push(endChatShells(id).then((n) => n && log("info", `background commands: ${n} of deleted chat ${id} stopped`)));
      browsers.forget(id);
    }
    void dropForks(ids);
    // And the texts its lists kept, which nothing reads again (sessions/service.js `forgetKeptTexts`).
    for (const id of ids) sessions.forgetKeptTexts(id);
    if (memory.archive?.retiringWorktreeSets().length) return Promise.allSettled(releases).then(archiveChildren);
  };
  // What is still open in each chat (the owner's plan of 11-02, Phase 4): its commands running, its coding agent's own
  // background tasks, its sub-agents working, asking, waiting or failed — said after a summary, after the agent's own
  // compaction, and at a turn's start where it changed since its agent heard it, which the chat's meta keeps.
  // The coding agent's own tasks in a session other than the one told (`theirs`): the agent the chat moved off, or one
  // of its sessions before a fresh one — named whose they are, which the one told can neither read nor stop.
  // And what waits on the main agent besides (the owner's of 11-09): its graph tasks' and team workers' changes, and
  // what its folder holds — a change's drift, failed captures, a deleted chat's work, Filament's copies and what is left
  // over, as Space › places shows them —, each repository read once for all its chats every five minutes at most
  // (`holdsOf`): reading each worktree's status is the dearest of it, and what is left over moves slowly.
  /** @type {Map<string, { at: number, p: Promise<import("./app/agent/still-open.js").FolderHolds | null> }>} */
  const holdsRead = new Map();
  const HOLDS_KEPT_MS = 5 * MORE_KEPT_MS;
  /** What a read that failed whole says of a repository: nothing, every part of it unread. */
  const unreadHolds = () => ({ unread: [...FOLDER_PARTS] });
  /**
   * A worktree's read that could not tell whether it is left over — it threw, or git would not read the folder, say
   * what is uncommitted in it, or compare its branch —: not one whose folder is gone, or that the folder fence refuses,
   * which are read and no leftover. @param {Awaited<ReturnType<typeof readWorktree>> | null} p
   */
  const untold = (p) => !p || (!p.missing && !p.refused && (!p.ok || (!!p.head && !p.uncommitted) || (!!p.mergedInto && p.merged == null)));
  /**
   * What a repository holds, each part git would not read named (`unread`): a part that failed lists nothing, which is
   * no word that nothing is there — Still open lets go of no dismissal for it (the re-read of 11-11). A folder in no
   * repository holds nothing (null).
   * @param {string} folder @returns {Promise<import("./app/agent/still-open.js").FolderHolds | null>}
   */
  const readHolds = async (folder) => {
    const wt = await worktreesOf(folder);
    if (!wt.ok) return gitAbove(folder) ? unreadHolds() : null;
    const [unsaved, deleted, copies, forks] = await Promise.all([
      unsavedCopies(folder).catch(() => null),
      deletedChatsWork(folder, { archive: () => memory.archive || null }).catch(() => null),
      copiesOf(folder).catch(() => null),
      forksOf(folder).catch(() => null),
    ]);
    const forked = forks?.ok ? forks.forks : [];
    const forkAt = new Set(forked.map((f) => normalizeCwd(f.path)));
    const into = wt.worktrees.find((w) => w.main)?.branch || null;
    const others = wt.worktrees.filter((w) => !w.main && !forkAt.has(normalizeCwd(w.path)));
    // Each read as Space › places reads it: one the folder fence refuses is not read, and so never said (GWC-89).
    const reads = await fewAtOnce(others, async (w) => {
      const f = await allowedFolderSoon(config.get(), w.path);
      return readWorktree(w, { refused: f.ok || f.status === 404 ? null : f.error, into }).catch(() => null);
    });
    const slugs = new Map((spaceStore.routinesAll?.() || []).map((/** @type {{ r: { title: string } }} */ { r }) => [runSlug(r.title), r.title]));
    const routine = slugs.size ? await routineBranches(folder, (b) => runOfBranch(b, slugs)).catch(() => null) : null;
    // Their disk as the footprint's reads last measured it — Space › places opened —: none said before one did.
    const sized = copies?.ok ? footprint.measured(copies.copies) : null;
    return {
      unsaved: unsaved?.ok ? unsaved.copies : [],
      deleted: deleted?.ok ? deleted.work.map((d) => ({ id: d.id, chainId: d.chainId, deletedAt: d.deletedAt, head: d.head, at: d.at })) : [],
      copies: copies?.ok ? [{ repo: copies.repo, count: copies.copies.length, bytes: sized?.bytes ?? null, ...(sized?.partial ? { partial: true } : {}) }] : [],
      // Whether a chat works in one now is read as the list is (`working` below): these are kept for minutes.
      worktrees: others.flatMap((w, i) => {
        const p = reads[i];
        return p && heldBack(p, [], { branch: true }) === null ? [{ path: w.path, branch: w.branch, into: p.mergedInto, head: String(w.head || ""), age: p.age.commit }] : [];
      }),
      branches: routine?.ok ? routine.branches.filter((b) => !b.worktree && b.base && b.ahead === 0).map((b) => ({ name: b.name, into: String(b.base), head: b.commit, age: null })) : [],
      forks: forked.filter((f) => !f.missing && !chainHeadOf(f.chain)).map((f) => ({ chain: f.chain, path: f.path, head: f.head, why: forkHeldBack(f) })),
      unread: /** @type {import("./app/agent/still-open.js").FolderPart[]} */ ([
        ...(unsaved?.ok ? [] : ["uncaptured"]),
        ...(deleted?.ok ? [] : ["deleted"]),
        ...(copies?.ok ? [] : ["copies"]),
        ...(reads.some(untold) ? ["worktrees"] : []),
        ...(slugs.size && !routine?.ok ? ["branches"] : []),
        ...(forks?.ok ? [] : ["forks"]),
      ]),
    };
  };
  /** @param {string} folder */
  const holdsOf = (folder) => {
    const key = normalizeCwd(folder);
    const had = holdsRead.get(key);
    if (had && Date.now() - had.at < HOLDS_KEPT_MS) return had.p;
    const p = readHolds(folder).catch(unreadHolds);
    holdsRead.delete(key);
    holdsRead.set(key, { at: Date.now(), p });
    if (holdsRead.size > 50) holdsRead.delete(/** @type {string} */ (holdsRead.keys().next().value));
    return p;
  };
  const stillOpen = createStillOpen({
    registry: subagents,
    archive: () => memory.archive || null,
    changes: (chainId) => changesOf(subagents.list(chainId), memory.archive?.metaOf(chainId, ["graph"])?.graph || null),
    threads: (chainId) => sessions.threadsOpen(chainId),
    more: async (chainId) => {
      const folder = space.cwdOf(chainId);
      if (!folder) return null;
      const subs = subagents.list(chainId);
      return moreOf({
        chain: chainId,
        folder,
        subs,
        failed: subagents.failedCaptures(),
        holds: await holdsOf(folder),
        project: !!space.projectOf(chainId),
        count: async (base) => {
          const r = await git(["rev-list", "--count", `${base}..HEAD`], { cwd: folder });
          return r.code === 0 && /^\d+$/.test(r.out.trim()) ? Number(r.out.trim()) : null;
        },
        // The worktrees a chat works in now (GW-D39), as Space › places reads them: a turn running, a sub-agent working,
        // a coding agent's own agents.
        working: (paths) => {
          const at = new Set([
            ...(sessionTurns.holders() || []).map((h) => memory.archive?.chainIdForKey?.(h.key)).filter(Boolean).map(String),
            ...(subagents.atWork?.() || []),
            ...[...agentTasks].filter(([, tasks]) => tasks.some((t) => AGENT_WORK.has(t.kind))).map(([chain]) => String(chain)),
          ]);
          const chats = memory.chatsIn([...paths]);
          return new Set(paths.filter((p) => (chats.get(p) || []).some((c) => at.has(c.id))));
        },
      });
    },
    tasks: (chainId, agentSession) => (agentTaskSessions.get(chainId) === agentSession ? agentTasks.get(chainId) || [] : []),
    theirs: (chainId, agentSession) => {
      const runs = agentTaskSessions.get(chainId);
      const tasks = (agentTasks.get(chainId) || []).filter((t) => t.background !== false);
      if (!runs || runs === agentSession || !tasks.length) return null;
      const up = agentTaskUpstreams.get(chainId);
      const found = up ? findUpstream(config.get(), up) : null;
      return { who: found ? agentTitle(found) : "the coding agent", tasks };
    },
    // A test's clock, which moves a turn past a long wait (still-open.js `waited`) without waiting it out.
    ...(typeof overrides.stillOpenNow === "function" ? { now: /** @type {() => number} */ (overrides.stillOpenNow) } : {}),
  });
  // A second look (HarnessV4_Space_Plan S3b, SG-D12): the Reviewer, read-only, on a move that asks — a review rule's call,
  // a dashboard's button —, as an agent of a chat that is there.
  const secondLook = createSecondLook({
    registry: () => subagents,
    events,
    chatOf: (id) => {
      const head = chainHeadOf(id);
      return head ? { title: String(head.title || "") } : null;
    },
    log,
  });
  // A sub-agent runs on the loop, or as the coding agent its name reaches first (HarnessV3-ACP AC6-1): a name with no
  // route, or one that reaches an agent only through a fallback, runs neither, and nor does one whose upstreams are all
  // switched off (AG-259: its first call would end with nothing sent, where a pool has another row to give). The
  // launch asks this, a pool of each of its rows, and the Agents page of a card's own model.
  // Nor does one whose provider said it cannot serve this account, while that holds (HarnessV3-TaskGraph-v2 TG2-D54): a
  // coding agent's too.
  /** @returns {Required<Pick<import("./core/model-choice.js").Book, "cfg" | "problem" | "account" | "held">>} */
  const launchChecks = () => {
    const cfg = config.get();
    return {
      cfg,
      problem: (name) => agentSessionOf(cfg, name) ? null : plainModelProblem(cfg, name, destinationFor)?.why || upstreamsOffProblem(cfg, name),
      account: (id) => accounts.view(id),
      held: (id, sent) => {
        const wall = wallFor(id, sent);
        return wall ? wallWords(wall, id) : null;
      },
    };
  };
  /** @param {string} name @param {string} [wire] @returns {string | null} */
  const subagentModelProblem = (name, wire) => subagentProblem(launchChecks(), name, wire);
  /** @param {string} name */
  const memoryTargetOf = (name, profiles = bridge.profiles.all()) => memoryTarget(launchChecks(), name, profiles);
  /** Why no sub-agent runs on a model's account, though chats do. @param {string} name */
  const workerProblem = (name) => {
    const cfg = config.get();
    const id = agentSessionOf(cfg, name);
    const up = id && findUpstream(cfg, id);
    return up ? destinationFor(up)?.agent?.workerProblem?.(up) ?? null : null;
  };
  // What a row of a session's pool needs of its model (HarnessV4_Tasks E15 step 8): why it cannot run an agent, how
  // many agents its provider takes at once — what a 429 taught, never the requests a minute its headers state (the
  // review of 11-05; a call's own wait reads those, dispatch/attempt.js) — and its price per million tokens for the
  // pool's editor. `at`: the source its name lands on and the name it receives there, whose slots across Filament it
  // takes (core/slots.js, team_v2_plan TV2-D8), and `seen` the ceiling its provider showed there, which lowers them for
  // a while.
  /** @param {string} name */
  const subagentModelFacts = (name) => {
    const place = placeOfName(config.get(), name);
    // What its provider showed lowers it for a while; a price card's maxConcurrency says nothing (the owner's 10-19).
    const seen = place?.up ? health.learnedCeiling(place.up.id, place.sent) : null;
    const limit = seen || null;
    const card = place ? priceCard(place.sent, place.up?.pricing, { upstream: place.up }) : null;
    return {
      problem: subagentModelProblem(name),
      limit,
      price: card ? { input: card.input, output: card.output } : null,
      at: place?.up ? { upstream: String(place.up.id), model: String(place.sent), name: String(place.up.name || place.up.id) } : null,
      seen: seen
        ? {
            cap: seen.cap,
            from: seen.from,
            ...("liftsAt" in seen && seen.liftsAt ? { liftsAt: seen.liftsAt } : {}),
            ...("times" in seen && Number(seen.times) >= 2 ? { takes: seen.takes, times: seen.times, since: seen.since, probing: !!seen.probing } : {}),
          }
        : null,
    };
  };
  /**
   * What a choice of a sub-agent's model reads (core/model-choice.js `Book`): the picker's models, the launch's own
   * check, each coding agent's account as Filament last heard of it, and where each coding agent stands — read only
   * where a refusal's words need it.
   * @param {import("./app/model-book.js").ModelBook | null} b
   * @returns {import("./core/model-choice.js").Book}
   */
  const choiceBook = (b) => ({
    ...launchChecks(),
    families: b?.families || [],
    reading: !b,
    agents: () => codingAgents.list().entries.map((e) => ({ id: e.id, name: e.name, state: e.state })),
  });
  // Sign-ins to remote MCP servers (HarnessV4_Settings_Plan HS-7): kept by the server's address in mcp-sign-ins.json,
  // sealed as the configuration's secrets are; every engine's servers take their tokens from here.
  const mcpSignIns = createMcpSignIns({ store: createSignInStore({ dataDir, encrypt: () => config.get().server?.encryptSecrets !== false, log }), selfBase, log });
  // Each agent's clock on a call (core/call-clock.js, s6 g-time): a test's own, scaled, where it gives one.
  const callClockOf = typeof overrides.callClock === "function" ? overrides.callClock : undefined;
  // A coding agent reaches each of its chat's MCP servers at Filament's door (http/mcp-connector.js, s6 g-gateway),
  // which holds the connection — the sign-in's token added there (the owner's of 11-07) — so the agent holds no secret,
  // and a renewal changes nothing it was given. Its key is this run's.
  // What each MCP server last listed of itself, kept past this run (services/mcp-listings.js): one that does not answer
  // as a chat begins, an IDE closed, is named as it last listed itself, by the loop and at the door alike.
  const mcpListings = createMcpListings(dataDir ? join(dataDir, String(STORE_FILES.mcpListings.file)) : null, { log });
  const connectors = createConnectorDoor({ auth: mcpSignIns.auth, log, results, kept: mcpListings, ...(callClockOf ? { clockOf: callClockOf } : {}) });
  // How each chat's agent was last given its MCP servers, as its turns met them: its MCP servers panel says it (s6 g-ui).
  const mcpReach = createMcpReach({ lines: createConnectorLines({ archive: () => memory.archive, events, hasRun: runs.hasRun, log }) });
  // Settings › Providers (HS-2): one provider added, changed or removed against the configuration as it stands.
  const providers = createProviders({ config, usage, machines, listedNames, newModels, heldModels, modelCounts });
  // Where a secret a chat's own agent asks the person for goes, and what keeps it there (t-secret-card): a provider's
  // key, tested before it is kept; a coding agent's sign-in key, as its sign-in keeps one; a Space app's secret.
  const secretAsks = createSecretAsks({
    config,
    providers,
    test: (u) => testUpstream(u, destinationFor),
    logins,
    apps: {
      projectOf: (chain) => spaceProjectOf(space, chain),
      secretsOf: (project, name) => dashboards.secretsOf(project, name),
      setSecret: (project, name, secret, value) => dashboards.setSecret(project, name, secret, value),
    },
    commands: commandSecrets,
  });
  // Filament's own server reaches the chats' servers through it, for its door to every tool of a session's (s6 g-door).
  mcp.connectors = connectors;
  // What Filament keeps whole of an answer its server hands a coding agent only a head of (s6 g-results).
  mcp.results = results;
  if (callClockOf) mcp.clockOf = callClockOf;
  // What the application layer (src/app) is handed: the services and adapters built above and the closures over them
  // that more than one use case needs. The shape is app/deps.js's AppDeps; every use case takes it as its first
  // argument instead of reaching into this scope.
  // The agent's browser (HarnessV4_Browser_Plan BR1): the desktop app holds its pages and connects for them
  // (`/api/browser/host`), and while no app is connected Chrome on this machine does, headless (b-headless);
  // each chat's tabs, the sites allowed and the developer's take-over are kept here. Filament's own address is opened
  // by no one: its API trusts this machine (the bug hunt of 10-30, DESK-1).
  // Filament is reached at every port it listens on — its own, and its doors' (the network's, the artifacts' beside it,
  // the tailnet's two), each handing its paths to the front door — on this machine's names and addresses, and where
  // Tailscale serves it: all of it read as a page asks, so a door turned on or moved is Filament's from then on. This
  // machine's addresses take milliseconds to read, so they are read again at most every `ADDRESSES_MS`.
  const ADDRESSES_MS = 2000;
  let addresses = { at: -Infinity, list: /** @type {string[]} */ ([]) };
  const machineAddresses = () => {
    if (Date.now() - addresses.at > ADDRESSES_MS)
      addresses = { at: Date.now(), list: Object.values(networkInterfaces()).flatMap((l) => (l || []).map((n) => n.address)) };
    return addresses.list;
  };
  /** @returns {{ ports: number[], names: string[], origins: string[] }} */
  const ownPlaces = () => {
    const s = config.get().server;
    const t = tailnet.state();
    return {
      ports: [selfPort(), lan.port(), artLan.port(), t.listening?.port, t.listening?.artPort, link.state().listening, ...link.ports()].filter((p) => Number.isInteger(p) && Number(p) > 0).map(Number),
      names: [s.host, ...(Array.isArray(s.allowedHosts) ? s.allowedHosts : []), ...lanNames(), ...machineAddresses()].filter((n) => typeof n === "string" && !!n),
      origins: [t.address, t.artifacts].filter((o) => typeof o === "string" && URL.canParse(o)).map((o) => new URL(String(o)).origin),
    };
  };
  /** @param {string} url */
  const browserOwn = (url) => {
    const o = ownPlaces();
    return filamentsOwn(url, o.ports, o.names, o.origins);
  };
  // A coding agent Filament launched asks its door to add nothing where the agent's own settings send its model calls
  // back to Filament (core/conversation.js `addsNothing`), and knows the door by the same places: Settings › Connect
  // writes the address its page was opened at, which may be this machine's on the network or the tailnet.
  bridge.ownPlaces = ownPlaces;
  codexBridge.ownPlaces = ownPlaces;
  const browserHost = createBrowserHost({
    log,
    places: ownPlaces,
    chrome: createHeadlessHost({ dataDir, own: browserOwn, log, find: overrides.findChrome || (() => findChrome()), ...(overrides.chromeSpawn ? { spawn: overrides.chromeSpawn } : {}), ending: (end) => void keepEnding(end) }),
  });
  // The passes of this machine's artifacts' addresses (http/artifacts.js `localArtifactsDoor`), signed with a key made
  // from the network's artifacts address's: where this machine's programs need the owner key, a page loads under one.
  const artifactPasses = createPasses({ key: hereKey(passKeyIn(dataDir)) });
  // A page that comes with no agent's call at work — a popup — is judged by its chat's rules, as a call would judge it.
  const browsers = createBrowsers({
    host: browserHost,
    log,
    own: browserOwn,
    looks: (chain, page) => {
      try {
        return ruleFor(rulesFrom(deps.sessions?.effectiveOf(chain) ?? null), BROWSER, { action: "snapshot", page })?.verdict !== "deny";
      } catch {
        return true;
      }
    },
    // A chat's agents' use of its browser, for the line over its box (the owner's of 11-02): on the events feed.
    moved: (chain, use) => events.publish("browser", { type: "browser", chainId: chain, ...use }),
    // A chat whose turn runs, or whose sub-agents do, keeps its tabs however long one stood unused. Asked first by the
    // minute's look, long after `chatBusy` below is made.
    working: (chain) => chatBusy(chain) || subagents.atWork().includes(String(chain)),
    // An artifact of this machine's opens under its pass where this machine's programs need the owner key: the tab's
    // page carries no credential of Filament's, as a frame of its page carries none.
    addressed: (url) => (loopbackTrusted(config.get().server) ? url : passedHere(url, selfPort(), () => holderPass(artifactPasses, { kind: "local" }, config.get().server))),
  });
  // Where plugins come from (HarnessV4_SpacesPlugins_Plan B1): Claude Code's and Codex's, read where they stand when the
  // Plugins page asks; the marketplaces the person adds, cloned into the data folder.
  const pluginSources = createPluginSources({ dataDir, codexHome: process.env.CODEX_HOME || "", log });
  // The plugins installed (B2): each copied at its commit into the data folder, its values per place, its updates; what
  // those on at a chat's place bring joins its settings as each request reads them (B3), its servers with the switch,
  // account and load the place picked for them in its Connectors.
  const plugins = createPlugins({ dataDir, config, sources: pluginSources, log, mcpLayers: (where) => mcpServers?.layersAt(where) ?? [], pack, spaceOf: (id) => memory.spaceOf(id) });
  pluginsOfCards = plugins;
  // Your teams onto orchestrator cards, once (app/teams-moved.js): now that the plugins' agents reach the card store, as
  // a team may name one of them.
  try {
    moveTeamCards({ dataDir, cards: agentCards, log });
  } catch (/** @type {any} */ e) {
    log("warn", `teams moved: your teams could not move onto orchestrators (${e?.message || e}): the next start tries again`);
  }
  // The cards that named a Cursor model, by Grok Build / Cursor's names, once (app/cursor-moved.js).
  try {
    moveCursorCards({ dataDir, cards: agentCards, cfg: () => config.get(), log });
  } catch (/** @type {any} */ e) {
    log("warn", `cursor moved: your cards' Cursor models could not move (${e?.message || e}): the next start tries again`);
  }
  // Those that named a model of a Codex account that went, once (app/codex-moved.js).
  try {
    moveCodexCards({ dataDir, cards: agentCards, cfg: () => config.get(), log });
  } catch (/** @type {any} */ e) {
    log("warn", `codex moved: your cards' Codex models could not move (${e?.message || e}): the next start tries again`);
  }
  // Your skills (HarnessV4_Skills_Plan S1-6): found on this computer, added from a folder or a git address, made here,
  // and Filament's own; those on at a chat's place join its settings after the plugins'. A change of the list rides the
  // feed, so the left bar's Skills counts again at once.
  const skillStore = createSkillStore({ dataDir, shippedDir: shippedSkills, pack: pack?.skills ?? null, log,
    onChanged: () => {
      events.publish("config", { type: "skills-changed" });
      sameSync.look("skills");
    },
    onWritten: () => sameSync.look("skills"),
    onRemoved: (r, rest) => {
      const key = skillKey(r);
      if (key && !rest.some((x) => skillKey(x) === key)) sameSync.deleted(key);
    },
  });
  skillsOfCards = skillStore;
  memory.skillAliases = () => skillStore.aliases();
  // A made skill's books (HarnessV4_Skills_Plan step 2): split into parts, a table of contents, a full-text index.
  const skillLibrary = createSkillLibrary({ log });
  /**
   * The copy placed for a chat of the person's, bound to it as their machine's app started it there (http/admin/
   * sessions.js), or to a chat made from that one (copies.js `adopt`): its turns work in it whatever agentLoop.roots
   * lists. @param {string} chat
   */
  const ownCopy = (chat) => {
    if (!chat) return "";
    const id = memory.archive?.metaOf?.(chat, ["copy"])?.copy;
    return typeof id === "string" ? remoteCopies.ownFolder(id, chat) : "";
  };
  const payments = createAccountPayments({ config, accounts, approved: () => wakesEased() });
  const fallbackPins = createFallbackPins({ config: config.get, payments,
    marker: (id) => memory.archive?.metaOf(id, ["fallback"])?.fallback, preset: (id) => memory.archive?.chainSettings(id)?.model?.fallbackPreset });
  /** @type {import("./app/deps.js").AppDeps} */
  const deps = {
    fallbackCall: fallbackPins.call,
    config: config.get,
    selfPort,
    selfBase,
    // The language servers, one pool for the loop's lsp tool and a coding agent's writes (k8): agentLoop.close ends them.
    lspPool: createLspPool({ log: (level, msg) => log(level, msg) }),
    plugins,
    skills: skillStore,
    mcpSignIns,
    mcpListings,
    connectors,
    mcpReach,
    secretAsks,
    browsers,
    subagents,
    machines,
    devices,
    agentsFolder: fencedFolder,
    ownAgents: ownDevice,
    ownCopy,
    // Parallelize tasks for a chat: its own switch, else Settings › Experimental's (`parallelFor`).
    parallelFor,
    log,
    usage,
    ops,
    events,
    runs,
    liveWords,
    memory,
    agentCards,
    pack,
    artifacts: artifactStore,
    space,
    thread,
    flow: flowTool,
    craft: crafterChats.tool,
    agentTurns,
    toolTails,
    agentTasks: (chainId) => agentTasks.get(chainId) || [],
    stillOpen,
    health,
    concurrency,
    checkInboundAuth: (req) => checkInboundAuth(req, config.get().server),
    readsEverySession: (req) => readsEverySession(req, config.get().server),
    readBody: (req) => readBody(req, config.get().server.maxBodyBytes),
    destination: destinationFor,
    finish,
    liveAborts,
    plan: (a) => plan(config.get, wireApiFor, a),
    providerCounts: providerCounts(createInputCounter().ticket, a => plan(config.get, wireApiFor, a), config.get),
    dryRun: (input, draft) => dryRunWith(config.get, wireApiFor, input, draft || config.get()),
    wireApiDetected,
    toolsRefused,
    modelsConfig: cfgForModels,
    noteAgentWindow,
    noteOutputCeiling,
    // A coding agent's account as its store reads it now, for what its failure says of it (TG2-D54).
    agentAccount: (id) => accounts.view(id),
    agentProfile: (id) => bridge.profiles.all()[id] || null,
    agentSignIn: (id, served, said) => logins.turnSaid(id, served, said),
    ownCallFolder: () => {
      const dir = join(dataDir, "agent-calls");
      mkdirSync(dir, { recursive: true });
      return dir;
    },
    agentHeartbeatMs: Math.max(1000, Number(overrides.heartbeatMs) || 15000),
    // How long an MCP call in a turn nobody watches may go silent (core/call-clock.js): a test's own, where it gives one.
    ...(Number(overrides.unwatchedCallMs) > 0 ? { unwatchedCallMs: Number(overrides.unwatchedCallMs) } : {}),
    // How long an ACP agent sitting idle on an earlier-round backgrounded call waits before waking directly (acp-turn.js).
    ...(Number(overrides.bgTaskIdleMs) > 0 ? { bgTaskIdleMs: Number(overrides.bgTaskIdleMs) } : {}),
    // The loop's Environment section (HarnessV3-SystemPrompt SP-D7): this machine, read behind a short per-folder cache,
    // with Filament's own address as the config states it, an IPv6 host in brackets, and its command line with its data
    // folder where that is not the one the command finds by itself — or the fixed one a test hands in.
    environment:
      typeof overrides.environment === "function"
        ? overrides.environment
        : cachedCapture((root) =>
            captureEnvironment(root, {
              listen: hostAndPort(listening?.host ?? config.get().server.host, selfPort()),
              cli: cliLine,
            }),
          ),
    // Today as that section's clock states it, for a session that runs past its day (n3): this machine's, or the one a
    // test hands in — a test that fixes the environment and hands in none fixes the day with it.
    today: typeof overrides.today === "function" ? /** @type {any} */ (overrides.today) : typeof overrides.environment === "function" ? null : () => clockOf(new Date()),
  };
  // Agent upstreams: the "model" is a local coding agent; its reply is relayed in the client's wire format.
  const agentTurn = createAcpTurn(deps);
  // The agent loop: one model with Filament's hands behind `agent/<model>` — ticks, budgets, pause-and-resume.
  const agentLoop = createAgentLoopTurn(deps);

  // The model-request pipeline (src/app/pipeline): parse → situate → chat commands → the session's engine → route →
  // budgets → composed → memory → handed → agent loop → view → the context stamp (observation only) → dispatch; each
  // stage answers the request or hands it on.
  const pipeline = createPipeline(deps, { agentTurn, agentLoop });
  // Native sessions (HarnessV2 §3): the archive chain is the session; a turn is composed from it and enters the
  // same pipeline as any /v1/messages request, addressed to its chain.
  // Each MCP server's last test in Settings › MCP servers, by its spec: the settings list shows it and the New Task
  // board dots the servers a chat will start (HarnessV4_Settings_Plan HC-26).
  const mcpTests = new Map();
  // The copies of the projects' worktree templates (HarnessV4_Four_Plan E19): a chat's turn waits for the one into its
  // worktree, and each copy's start and end ride the feed with its chat's row.
  const copies = createWorktreeCopies({ memory, log, publish: (chainId, e) => events.publish("copies", { ...e, chainId }) });
  /**
   * Whether a turn that wakes a chat's agent is on its way — `held: false`, the waker's own not while it waits out a
   * failed turn's wait (wake.js `coming`): set once the waker stands, below; none is before.
   * @type {(chainId: string, o?: { held?: boolean }) => boolean}
   */
  let wakeComing = (_chainId, _o) => false;
  /** A chat's turn that ended, told to the waker that tries a failed wake again: set once it stands, below. */
  let wakeEnded = (/** @type {string} */ _chainId, /** @type {boolean} */ _kept, _uncertain = false) => {};
  /** A driving goal's next round sent to a chat: set once the waker stands, below; none is before. */
  let goalRound = (/** @type {string} */ _chainId) => {};
  /** Whether that round waits for a connection to be free again, and the round let go of: set with it. */
  let roundWaits = (/** @type {string} */ _chainId) => false;
  let roundOver = (/** @type {string} */ _chainId) => {};
  /** A chat's wakes and goal round asked again once the room made for it is no message's: set once the wakers stand. */
  let roomMade = (/** @type {string} */ _chainId) => {};
  /**
   * Filament's no for the person to a permission card nobody answered in its wait (core/card-wait.js): the chat's own
   * turn, set once Filament can post one, below.
   * @type {(chainId: string) => Promise<{ status: number, body: any }>}
   */
  let cardUnanswered = async (_chainId) => ({ status: 503, body: { error: "Filament is starting" } });
  /**
   * The turn that goes on where the person moved a chat while its turn ran (the owner's of 12-05): the chat's own turn,
   * set once Filament can post one, below.
   * @type {(chainId: string) => Promise<{ status: number, body: any }>}
   */
  let switchTurn = async (_chainId) => ({ status: 503, body: { error: "Filament is starting" } });
  /** @type {(id: string, source: number) => Promise<{ status: number, body: any }>} */
  let recoveryTurn = async () => ({ status: 503, body: { error: "Filament is starting" } });
  // Letters between chats (the owner's of 11-04): a chat's agent writes another chat with its envelope tool, and the
  // registry delivers it sealed — into that chat's running turn, or woken for it.
  // One between a thread and its lead is kept for both chats' cards, and the `turns` topic says so: a page showing either
  // reads its cards of its threads again (sessions/service.js `threadCards`).
  const letters = createLetters({
    archive: () => memory?.archive ?? null,
    registry: () => subagents,
    guides: (from, to) => !!guidance?.mayWrite(from, to),
    kept: (l) => {
      events.publish("turns", { type: "thread-cards", chainIds: [l.from, l.to] });
      sessions.threadInTurn(l.from, l.to);
    },
    // A thread on another machine's follower (app/remote-threads.js), made further down: it sends what its lead writes it.
    there: { queued: (standIn) => remoteThreads?.queued(standIn), held: (standIn) => (remoteThreads ? remoteThreads.held(standIn) : "unfollowed") },
    log,
  });
  // The idle wake (sessions/idle-wake.js, the owner's of 11-08: "so that you are not stuck forever"): a chat's agent that
  // ended its turn while a background command of its own runs — a shell its main agent started or the person sent to the
  // background, or its coding agent's own background shell — is told after `sessions.idleWakeMinutes` that the command
  // runs on, as a command's end is told: kept untold, and the waker sends the chat its turn. Never where a turn holds the
  // chat, a question waits, the person stopped or archived it (`sessions.idleHeld`), or something else that wakes it is
  // due or on its way. Each change rides the `turns` topic for the chat's status and Now.
  /**
   * Whether a chat's coding agent's own background tasks are those of the agent the chat runs on now (the owner's of
   * 11-08): a chat moved off that agent — to the loop, or another — is not woken for them, as though they were its new
   * agent's. True where the bridge named no upstream.
   * @param {string} chainId
   */
  const tasksOfChatAgent = (chainId) => {
    const up = agentTaskUpstreams.get(chainId);
    if (!up) return true;
    // The chat's model as its turns read it: its settings', else the one its chain was opened on (another client's).
    const name = String(sessions.effectiveOf(chainId)?.model?.name || memory.archive?.chainHead(String(chainId))?.model || "").trim();
    const inner = parseAgentModel(name)?.model || name;
    return !!inner && agentSessionOf(config.get(), inner) === up;
  };
  // What each chat is owed a wake for, kept with it so a restart loses none of it (sessions/owed-wakes.js, the nudge map
  // of 11-10: "Nothing wakes a chat after a restart"): what waits untold for its agents, its come-back and its idle
  // check-in, as each changes. Filament's own stop ends the keeping first: what that stop clears stays kept.
  const owedKeeper = createOwedKeeper({ archive: () => memory?.archive ?? null, log });
  // `failed`: the start's own keep of a chat (`restoreOwed`), with the parts it could not give back, which the keeper
  // leaves as they were kept; a change's keep names none.
  // One given to another machine is owed nothing more here: what went with it stays on the copy as it went.
  const keepOwed = (/** @type {string} */ chainId, /** @type {import("./app/sessions/owed-wakes.js").OwedPart[] | undefined} */ failed = undefined) =>
    chatOwners.awayOf(chainId)?.standing !== "given" && owedKeeper.keep(chainId, { untold: untoldOf(chainId), comeBack: comeBackKept(chainId), idle: idleWake.kept(chainId) }, failed);
  // The clock a chat's come-back and its idle check-in wait on, and that the start reads to tell a kept one still to
  // come from one whose time came while Filament was not running (core/ports.js `WakeClock`): the system's, or a test's
  // held still across a restart (`overrides.wakeClock`, test/owed-wakes-restart.test.js), so a kept timer is still to
  // come at the start however long the restart took, and comes as the test moves the clock on.
  const wakeClock = /** @type {import("./core/ports.js").WakeClock} */ (overrides.wakeClock) || SYSTEM_WAKE_CLOCK;
  useWakeClock(wakeClock);
  const idleWake = createIdleWaker({
    clock: wakeClock,
    minutes: () => config.get().sessions?.idleWakeMinutes,
    running: (chainId) => [
      ...runningShellsOf(chainId)
        .filter((s) => s.agent === null)
        .map((s) => ({ id: s.id, command: s.command, startedAt: s.startedAt })),
      ...(tasksOfChatAgent(chainId) ? agentTasks.get(chainId) || [] : []).filter((t) => t.background && t.kind === "local_bash").map((t) => ({ id: t.id, command: t.description || "a background shell", startedAt: t.since })),
    ],
    // A check-in armed again after a restart, whose commands that restart ended, waits on nothing else: the restart's word
    // of them waits untold beside it (agent/commands.js `tellStoppedCommands`), and anything else owed goes in its wake.
    // One held only by another wake owed that is not on its way is "owed": a few such and it is told all the same.
    blocked: (chainId, { restored = false } = {}) => {
      if (sessions.idleHeld(chainId)) return true;
      // Nothing the chat runs on can take a turn: a check-in would only be refused, and its session keep each one.
      if (knownHold(chainId)) return "hold";
      if (restored) return false;
      if (wakeComing(chainId)) return true;
      return wakeDue(chainId) || subagents.reportsDue(chainId) || subagents.lettersDue(chainId) || sessions.goalOwed(chainId) ? "owed" : false;
    },
    tell: (chainId, { id, text, kind = "idle" }) => tellLater({ session: chainId, agent: null }, { id, command: "", code: null, kind, text }),
    changed: (chainId, wake) => {
      events.publish("turns", { type: "idle-wake", chainId, idleWake: wake });
      keepOwed(chainId);
    },
    log,
    // A live test's minute (test/idle-wake-live.test.js), or each chat's (the parity stage's): a real one everywhere else.
    minuteMs:
      typeof overrides.idleWakeMinuteMs === "function"
        ? (/** @type {string} */ chat) => Math.max(50, Number(/** @type {(chat: string) => number} */ (overrides.idleWakeMinuteMs)(chat)) || 60_000)
        : Math.max(50, Number(overrides.idleWakeMinuteMs) || 60_000),
  });
  // A chat's watchers, for the line over its box (the plan of 11-11, its w8): its transcript carries the list, and each
  // change of a Space that moves a chat's list says it again, whole, on the `turns` topic, which every page hears. The
  // turns of a chat its watchers reviewed go the same road, for the chip under each (`reviews`).
  const chatWatching = createChatWatchers({
    spaces: spaceStore,
    nameOf: (chainId) => space.nameOf(chainId),
    publish: (chainId, watchers) => events.publish("turns", { type: "watchers", chainId, watchers }),
    publishReviews: (chainId, reviews) => events.publish("turns", { type: "reviews", chainId, reviews }),
    log,
  });
  const stopSayingWatchers = events.subscribe("space", () => chatWatching.moved());
  const accountBook = () => ({
    ...launchChecks(), now: Date.now(), payments,
    families: modelBook.now()?.families || [],
  });
  const accountReads = {
    read: accountBook,
    fresh: () => modelBook.fresh(),
    refresh: async (id) => {
      const up = findUpstream(config.get(), id);
      if (up && isAgentUpstream(up)) await logins.check(up);
    },
    payments,
  };
  const accountRoute = createAccountRoutes(accountReads);
  const agentSelf = createAgentSelf({ config, destination: destinationFor });
  const sessions = createSessions({
    fallbackPins,
    fallback: createFallback({
      ...accountReads,
      fresh: async ids => {
        await Promise.all(ids.map(firstListing));
        return modelBook.fresh();
      },
      lastSuccess: (id) => health.state.get(id)?.lastOkAt || 0,
      wall: (id, sent) => {
        const w = wallFor(id, sent);
        return w ? { why: wallWords(w, id), until: w.until ?? null, spent: w.kind === "out" } : null;
      },
    }),
    accountRoute,
    memory,
    config,
    pipeline,
    ops,
    log,
    forkSession: (chainId, args) => forkSession({ memory }, chainId, args),
    sessionTurns,
    subagents,
    // A result handed on to a chat's agent that waits for its turn to end (app/result-delivery.js, made below): its work
    // stretch goes on while one does.
    results: () => handOn,
    // A message that asks the main agent for a flow (`/flow`, HarnessV4_OneAgent_Plan OA3): the runner made below says
    // what it may draft, and the person's agents and teams the line ahead of its words names.
    flows: () => flowRunner,
    // What is kept behind a session's graph's tasks (E33), marked in the graph that comes back after a summary: the
    // runner made below reads it.
    graphKept: (chainId) => graphs.kept(chainId),
    // Where its planner stands after that graph, the running and paused tasks' checkpoints in it (E41 P1); `starting`, as
    // the turn starting now says it (a switch's handover).
    graphWhere: (chainId, o) => graphs.where(chainId, { back: true, starting: !!o?.starting }),
    // What is still open in a chat, last in that block, and what its main agent heard of it once a summary lands.
    stillOpen,
    // The side-by-side card (Phase 5): its agent suggests it (the owner's of 11-10), kept with the graph by the runner
    // made below, and the transcript draws the one that stands.
    sideOffers: { offered: (chainId) => graphs.offered(chainId) },
    // A planning turn holds what its graph changes for the person's Approve, which lets it go (the owner's plan mode of 11-06).
    plans: { turn: (chainId, on) => graphs.planTurn(chainId, on), carryRefusal: (chainId) => graphs.carryRefusal(chainId), carry: (from, to, o) => graphs.carry(from, to, o), fork: (from, to, o) => graphs.fork(from, to, o) },
    records: usage,
    // A chat another machine's agents started in a copy here holds it while its turns run, and a while after for a
    // follow-up; one whose copy went to a newer launch is refused (services/copies.js `lease`, `grace`).
    copyLease: {
      start: (id, chat, person) => remoteCopies.lease(id, chat, person),
      end: (id, until, chat) => void remoteCopies.grace(id, until, chat),
      own: ownCopy,
      adopt: (id, chat, from, folder) => remoteCopies.adopt(id, chat, from, folder),
      leave: (id, chat) => remoteCopies.leave(id, chat),
      rejoin: (id, chat, folder) => remoteCopies.rejoin(id, chat, folder),
    },
    // A running compaction's progress rides the events feed every page holds, with its session's id
    // (HarnessV3-FailurePoints §5.1 item 3; HarnessV4_Tasks U3-5).
    publish: (chainId, e) => events.publish("compactions", { ...e, chainId }),
    // The loop's paused turns: one whose question ended with no answer's turn is let go with its in-process work.
    parks: { letGo: (chainId) => agentLoop.letGo(chainId) },
    previewTools: agentLoop.previewTools,
    providerCounts: deps.providerCounts,
    runs,
    // The New Task board weighs the reader model by the loop's own refusal rule (HarnessV3-NewTask NT-D6), and the
    // Environment section by the loop's own capture (HarnessV3-SystemPrompt SP-D7).
    modelProblem: (name) => plainModelProblem(config.get(), name, destinationFor)?.why || null,
    backingModelProblem: subagentModelProblem,
    // A model whose every upstream the health board holds as a wall (an allowance spent, an account refused): it writes
    // no summary now, a switch's handoff among them (the owner's of 12-07).
    walled: (name) => walledProblem(config.get(), name, wallFor),
    environment: deps.environment,
    agentCards,
    // What the agents of a thread on another machine run on (app/lead-agents.js): a model's provider as another Filament
    // knows it, and a model that machine sent as it runs here, where its device's agents may run on it.
    agentRows: {
      provider: (model) => providerElsewhere(config.get(), model),
      here: (row, device) => {
        const at = servedHere(row.model, row.provider, choiceBook(modelBook.now()), { may: servedTo(config.get(), devices.get(device)), problem: workerProblem });
        return "model" in at || tellsProviders(device) ? at : { why: "not for your agents here" };
      },
    },
    pack,
    // The machines paired for Filament's agents now, which a draft's weight names as its first turn's prompt does.
    agentsPaired: () => agentsMachines(machines),
    // A coding agent's session makes room with the agent writing Filament's summary of it (HarnessV3-ACP AC5-4).
    agentSelf,
    owners: chatOwners,
    agentTasks: (chainId) => agentTasks.get(chainId) || [],
    agentTaskStop: (chainId, taskId) => bridge.stopTask(chainId, taskId),
    // The board and the fit weigh the space tool where the turn offers it: a project whose Space the person made.
    spaceMade: (project) => spaceStore.has(project),
    chatWatchers: (chainId) => chatWatching.of(chainId),
    chatWatching,
    mcpTests,
    copies,
    // Whether a coding agent takes Filament's MCP server: over HTTP, as it declared at its last start, else over stdio
    // through the relay (toolset.js `relayHere`). One that takes neither has no tool of Filament's, and the lines ahead
    // of a message say so.
    agentTakesMcp: (id) => (config.get().upstreams || []).find((u) => u.id === id)?.type !== "acp" || takesHttpMcp(bridge.profiles.all()[id]) || relayHere(),
    // The loop's switches whose flip opens a coding agent's session again (k13), as its bridge says: Codex's thread by
    // its own list, an agent over ACP by Filament's tools and — where its adapter holds its own back by name (acp/toolset.js
    // `CLAUDE_HELD_FOR`) — Claude Code's: as it declared on starting (`rawMessages`, kept across restarts); before it ever
    // started here, as its program is Claude Code's, the one adapter that does, so a chat's first print weighs its flips
    // too. Cursor's SDK takes Filament's tools with every message: none.
    // One that declared it can open no session again (neither session/load nor session/resume) keeps its session
    // whatever moved, saying so, and opens none: nothing asks. So do those whose flip moves what its process starts with (Copilot
    // CLI's own tools a switch stands for, own-agents.js `switchesAtStart`), its session opened again in another.
    agentReopensOn: (id) => {
      const u = (config.get().upstreams || []).find((x) => x.id === id);
      if (u?.type === "codex") return CODEX_SESSION_SWITCHES;
      if (u?.type !== "acp") return [];
      const declared = bridge.profiles.all()[id];
      if (declared?.sessions && !declared.sessions.load && !declared.sessions.resume) return [];
      return acpSessionSwitches({ holds: declared ? declared.rawMessages === true : agentKey(u) === "claude-code", atStart: switchesAtStart(u) });
    },
    // What a coding agent declared at its last start: its adapter's version says what of a change of the chat's model or
    // effort its running turn follows, as its bridge reads the same profile at the turn's step.
    agentProfile: (id) => bridge.profiles.all()[id] || null,
    // Whether a chat is another machine's agents' whose device holds no Full control here: its coding agent opens
    // without the person's own settings, so what its print reads of them goes as its turn reads it (plug-twice).
    agentsFenced: (chainId) => {
      const id = agentDeviceOf(chainId);
      return id !== null && !fullControl(devices, id);
    },
    cardSkills: (card, tool) => cardSkillsText(readCardSkills(card.skills, libraryFinder(skillStore)), { name: card.name, tool }),
    // What the plugins and skills on at a chat's place bring (HarnessV4_SpacesPlugins_Plan B3, HarnessV4_Skills_Plan
    // S1-6): the board, the instructions row and the fit read the document a turn would.
    withPlugins: (doc, where) => skillStore.into(plugins.into(doc, where)),
    // A turn that wakes a chat's agent on its way keeps its work stretch going (sessions/stretch.js).
    wakeComing: (chainId, o) => wakeComing(chainId, o),
    // A thread on another machine at work there, as its follower read it: its lead waits on it.
    remoteAtWork: (chainId) => !!remoteThreads?.atWork(chainId),
    // …and as its pages show it: its machine, its chat there, its branch here and its state there.
    remoteStandIn: (chainId, read) => remoteThreads?.standIn(chainId, read) ?? null,
    // A turn Filament started by itself that failed before its model did any work gave back what it carried (the owner's
    // of 11-11): the waker wakes the chat for it again, a few times.
    wakeEnded: (chainId, kept, uncertain) => wakeEnded(chainId, kept, uncertain),
    // A check Filament runs for a chat's task graph keeps its stretch going: its verdict wakes the agent.
    graphChecks: (chainId) => ({ checks: graphs.checking(chainId), check: graphs.checkNow(chainId) }),
    goalRound: (chainId) => goalRound(chainId),
    roundWaits: (chainId) => roundWaits(chainId),
    roundOver: (chainId) => roundOver(chainId),
    // No wake or goal round runs while room is made for a chat (the owner's of 11-09): asked again after — and a
    // watcher's turn held back for it goes then (app/routines.js `freed`).
    roomMade: (chainId) => {
      roomMade(chainId);
      routines?.freed(chainId);
      guidance?.freed(chainId);
    },
    // A permission card nobody answered in its wait: Filament says no for the person, and the paused turn goes on (the
    // owner's of 11-30).
    cardUnanswered: (chainId) => cardUnanswered(chainId),
    // A move to another engine, provider or account the person made while the chat's turn ran: that turn ended at its
    // next step, and this one goes on there (the owner's of 12-05).
    switchTurn: (chainId) => switchTurn(chainId),
    recoveryTurn: (id, source) => recoveryTurn(id, source),
    idleWake,
    wakeClock,
    // Each message of the person's tells letters which chats its agent may write to (the owner's of 11-04).
    letters,
    // Each turn's end, on every engine, to the watchers (the plan of 11-11).
    turnEnded: (chainId, t) => {
      watchEvents?.turnEnded(chainId, t);
      mcpEvents.turnEnded(chainId, t);
    },
    // A thread's folder archiving put away, made again before a turn of it runs (app/thread-archive.js).
    threadReady: (chainId) => (threadArchive ? threadArchive.ready(chainId) : Promise.resolve(/** @type {{ ok: true }} */ ({ ok: true }))),
    worktreeSets,
    // A turn on a coding agent that moves to the program this release was tested with, at its first start, waits for it.
    agentHold: (upstreamId) => agentUpdates?.heldFor(upstreamId) ?? null,
    // The sessions' clock, a test's own where it moves time on (a cache's life run out: test/agent-compaction-line.test.js).
    ...(typeof overrides.sessionsNow === "function" ? { now: /** @type {() => number} */ (overrides.sessionsNow) } : {}),
  });
  sessionsForCensus = sessions;
  switchWeigh = (chainId) => sessions.weighSwitch(chainId);
  // A chat another machine's agents work in, in a copy here, holds it while its sub-agents or background commands go on
  // past its turns, its coding agent's own among them: no newer launch takes it from under them (services/copies.js
  // `setWorking`).
  remoteCopies.setWorking(
    (chat) => runningShellsOf(chat).length > 0 || subagents.list(chat).some((s) => s.status === "running") || (agentTasks.get(chat) || []).some((t) => t.background !== false),
  );
  // A chat deleted lets go of the copy it was bound to: the person's (Run on) is no one's own then.
  remoteCopies.setChatThere((chat) => memory.archive?.hasChain?.(chat) !== false);
  // A thread of a chat on another machine holds the copy it works in while it stands: not archived, or with a thread of
  // its own that is not — that one's worktree, or the branch its work comes back onto, is the copy's, detached since or
  // not —, the agents' device that started it not revoked (http/admin/sessions.js `agentLead`).
  remoteCopies.setThreadStands((chat, folder) => {
    const m = memory.archive?.metaOf?.(chat, ["agentDevice", "agentLead", "archived"]);
    if (typeof m?.agentDevice !== "string" || typeof m?.agentLead?.chat !== "string") return false;
    const d = devices.get(m.agentDevice);
    if (!d || d.revokedAt != null) return false;
    return !m.archived || !!threadArchive?.standing(chat).length ||
      !!memory.archive?.agentChats([m.agentDevice]).some((c) => !c.archived && c.tree && folderKeyOf(c.tree.main) === folderKeyOf(folder));
  });
  // The threads a chat waits on (the owner's design of 11-30, screen 6), said on the `turns` topic as a turn of it or of
  // one of its threads takes or lets go of its chat: for the chat whose agent started it, and for it where its own agent
  // started any. The line after its last turn follows them.
  /** The threads a chat waits on, said on the `turns` topic. @param {string} id */
  const sayThreadWaits = (id) => events.publish("turns", { type: "waits", chainId: id, waits: sessions.threadsWaited(id) });
  threadWaitsMoved = (chainId) => {
    // A thread of a chat on another machine: that machine's read of its letters, waiting for its state to move, hears it.
    letters.stir(chainId);
    try {
      const link = memory.archive?.threadsOf?.(chainId);
      if (!link) return;
      for (const id of [link.from, link.started.length ? chainId : null]) if (id) sayThreadWaits(id);
      // …and the work stretch of the chat whose agent started it, which counts them (sessions/stretch.js `weigh`), so
      // Now's row says what the line after its last turn says. The chat's own is its own turn's to weigh, at its start
      // and its end.
      if (link.from) sessions.stretchWeigh(link.from);
      // …and what is still open for its agent, which hears of a thread that failed at its next step.
      if (link.from) stillOpen.threadMoved(link.from);
    } catch (/** @type {any} */ e) {
      log("warn", `threads: what chat ${chainId}'s lead waits on was not said again (${e?.message || e})`);
    }
  };
  waitsMoved = (chainId) => {
    letters.stir(chainId);
    try {
      sayThreadWaits(chainId);
      sessions.stretchWeigh(chainId);
    } catch (/** @type {any} */ e) {
      log("warn", `threads: what chat ${chainId} waits on was not said again (${e?.message || e})`);
    }
  };
  /** What a chat waited on ended with no turn of it: who waits for the chat's last reply looks again. @param {string} chainId */
  const rests = (chainId) => {
    const key = memory.archive?.chainHead(chainId)?.key;
    if (key && sessionTurns.holder(key)) return;
    for (const w of [routines, spaceAsks, threads]) w?.released(chainId);
  };
  // A thread is at work for its lead while its own work stretch goes on between its turns — its command running, its
  // sub-agent at work, its own threads (sessions/service.js `threadsWaited`) —: as that stretch begins, ends or moves
  // with no turn of the thread's — the person's Stop of its last command, a wake of it come to nothing —, what its lead
  // waits on is said again and the lead's stretch weighed again, as at a thread's turn's start and end.
  const stopThreadStretches = events.subscribe("compactions", (/** @type {any} */ e) => {
    // A chat that waited to go on after a plan limit does not any more.
    if (e?.type === "switch" && e.accountRecovery?.goes === false) return rests(String(e.chainId));
    if (e?.type !== "stretch" || !e.chainId) return;
    letters.stir(String(e.chainId));
    if (!e.since) rests(String(e.chainId));
    try {
      const lead = memory.archive?.threadsOf?.(String(e.chainId))?.from;
      if (lead) waitsMoved(lead);
    } catch (/** @type {any} */ e2) {
      log("warn", `threads: what chat ${e.chainId}'s lead waits on was not weighed again (${e2?.message || e2})`);
    }
  });
  // Late-bound on purpose: the service takes the pipeline, the pipeline's commands take the service — a cycle
  // resolved by reading the property at call time (the /autofit command), never at wiring time.
  deps.sessions = sessions;
  // The sessions' task graphs (HarnessV3-TaskGraph G2, G3): one runner for the process. Every change to a session's
  // graph goes through it — the planner's tasks calls, the agent's or a team's lead's, and what Filament does by itself:
  // it starts the tasks' work, runs their reviews, merges their changes into the folder and tells the planner each
  // end. It reads the archive as memory holds it at each call.
  // What the planner keeps behind its graph's tasks (HarnessV4_TaskNotes_Plan E33): on disk with the chat, never in its
  // record — a file from the chat's folder or the folders the agent may work in, a picture one of the chat's agents drew.
  const taskNotes = createTaskNotes({ dir: dataDir ? join(dataDir, "task-notes") : null, log });
  const graphNotes = createGraphNotes({
    notes: taskNotes,
    ...graphNoteSources({
      config,
      dataDir,
      folderOf: (chainId) => (memory.archive ? sessions.launchInfo(chainId)?.cwd || null : null),
      // A chat another machine's agents started keeps what their fence lets them reach (x-keep).
      agentsChat: (chainId) => {
        const device = memory.archive?.metaOf(chainId, ["agentDevice"])?.agentDevice;
        return typeof device !== "string" ? null : fullControl(devices, device) ? "full" : "fenced";
      },
      fileRefusal: agentFileRefusal,
      picture: (chainId, name) => subagents.picture(chainId, name),
      // The chat's own pictures, newest first: its turns' and its own, each read when asked.
      ownPictures: (chainId) => {
        const a = memory.archive;
        const own = a?.metaOf(chainId, ["visuals"]);
        if (!own) return [];
        /** @param {any} v @param {number} at @param {() => any} read */
        const one = (v, at, read) => (v?.id ? [{ id: String(v.id), title: String(v.title || ""), at: Number(v.at) || at, code: () => { try { const x = read(); return typeof x?.code === "string" ? x.code : null; } catch { return null; } } }] : []);
        return [
          .../** @type {NonNullable<typeof a>} */ (a).getTurns(chainId).flatMap((/** @type {any} */ t) => (Array.isArray(t.meta?.visuals) ? t.meta.visuals : []).flatMap((/** @type {any} */ v) => one(v, Number(t.started_at) || 0, () => sessions.turnVisual(chainId, Number(t.n), String(v.id))))),
          ...(Array.isArray(own.visuals) ? own.visuals : []).flatMap((/** @type {any} */ v) => one(v, 0, () => sessions.sessionVisual(chainId, String(v.id)))),
        ].sort((x, y) => y.at - x.at);
      },
    }),
  });
  const graphs = createGraphRunner({
    archive: {
      metaOf: (chainId, keys) => memory.archive?.metaOf(chainId, keys) ?? null,
      mergeMeta: (chainId, patch) => memory.archive?.mergeMeta(chainId, patch) ?? null,
      openGraphs: () => memory.archive?.openGraphs() ?? [],
      // The chat's turn now, which a task added or changed keeps (11-09).
      newestTurnN: (chainId) => memory.archive?.newestTurnN(chainId) ?? 0,
    },
    registry: subagents,
    events,
    log,
    // Memory's open threads a task finishes (HarnessV4_GraphThreads E28): read as the call is, closed at its done.
    threads: memoryThreads(memory),
    // What else is open beside the graph, said after a done or a tick (the owner's of 11-10).
    alsoOpen: (chainId, skip, said) => stillOpen.also(chainId, skip, said),
    personAt: (chainId) => Number(memory.archive?.metaOf(String(chainId), ["personAt"])?.personAt) || null,
    notes: graphNotes,
    // What the folder changed while a task of the agent's own ran, from git (HarnessV4_TaskGraphPlus_Plan E41 P2 case 11),
    // and what of a merged task's change is still uncommitted (11-09).
    folders: {
      ...taskFolders, uncommitted: uncommittedIn,
      places(chainId, cwd) {
        const id = memory.archive?.worktreeSetOf(chainId);
        return id ? worktreeSets().places(id, cwd) : null;
      },
    },
    // A plan offered on a card under the person's turn that runs (the owner's plan mode of 11-06): marked on the turn,
    // which stamps it at its end; the page hears it on the feed and draws the card then.
    offerPlan: (chainId, offer) => {
      const id = sessions.offerPlanInTurn(chainId, offer);
      events.publish("turns", { type: "plan-offer", chainId: id, depth: offer.depth, side: offer.side });
    },
    // A check moved to its next command or ended: the chat's work stretch says what keeps it now (the owner's of 11-06).
    onCheck: (chainId) => sessions.stretchWeigh(chainId),
    // The watchers hear each task done or blocked, and a turn's tasks marked done (the plan of 11-11).
    onGraphKept: (chainId, was, next) => watchEvents?.graphKept(chainId, was, next),
    // Parallelize tasks for the chat, read at each call (the owner's of 11-09; `parallelFor`): on, the person's consent —
    // the tasks answers say to start what can run at once now, and no side-by-side card is offered.
    parallel: parallelFor,
    // Off, a new task for a sub-agent that changes files waits on the chat's card for the person's yes (held-launch.js).
    holdsWriters: holdsWritersNow,
    // The chat's own model, as its turns read it: a side-by-side card in a coding agent's chat runs its tasks on it.
    chatModel: (chainId) => String(sessions.effectiveOf(chainId)?.model?.name || memory.archive?.chainHead(String(chainId))?.model || "").trim() || null,
  });
  deps.graphs = graphs;
  /** The waker's way to a chat a report came for (10-28): set once the waker stands, below; none is woken before. */
  let wakeForReport = (/** @type {string} */ _chainId) => {};
  subagents.setContext({
    // A chat's agent writes another chat a letter, or answers one (app/letters.js).
    sendLetter: (chainId, input, o) => letters.send(chainId, input, o),
    card: (tag) => agentCards.find(tag),
    cards: () => agentCards.list(),
    settings: effectiveOf,
    // Where a chat's setting comes from: an agent's launch keeps to the list the person set (the owner's of 11-19).
    settingFrom: (chainId, path) => (memory.archive ? (resolveChainSettings(memory.archive, config.get(), chainId)?.sources?.[path] ?? null) : null),
    leadLists: (chainId) => sessions.leadListsOf(chainId),
    readsOnly: (chainId) => {
      const tag = sessionMetaOf(effectiveOf(chainId));
      return !!tag && holdOf(chainId, tag, agentCards.find(tag)).reads;
    },
    // A card's skills, read from your Library where its sub-agent starts (agent/card-skills.js).
    cardSkills: (skills) => readCardSkills(skills, libraryFinder(skillStore)),
    session: (chainId) => (memory?.archive ? sessions.launchInfo(chainId) : null),
    worktreeSets,
    view: (chainId, strategy, o) => (memory?.archive?.hasChain(chainId) ? sessions.contextView(chainId, strategy, o) : Promise.resolve(null)),
    // Asked whether the archive holds the chat or not: what is uncommitted and a range need git alone.
    changes: (chainId, source, o) => sessions.handedChanges(chainId, source, o),
    windowView: (chainId, o) => (memory?.archive?.hasChain(chainId) ? sessions.windowView(chainId, o) : Promise.resolve(null)),
    sinceMessage: (chainId) => (memory?.archive?.hasChain(chainId) ? sessions.sinceMessage(chainId) : 0),
    asking: (chainId) => !!memory?.archive?.hasChain(chainId) && sessions.asking(chainId),
    // A sub-agent's brief (HarnessV3-Memory M7-1), in its session and on the turn that launched it.
    brief: ({ chainId, projectId, launchedBy, task, tools, model }) =>
      memory.scope({ role: "agent", project: projectId, chain: chainId, turn: memory.archive?.turnOfRequest(chainId, launchedBy) ?? null }).brief({ purpose: "subagent", task, tools, model }),
    // Why Memory settings leave a sub-agent's work out on the model it went on to: its brief is not sent there.
    leftOut: (chainId, model) => memory.subagentLeftOut(chainId, model),
    // What a sub-agent found (HarnessV3-Memory M7-2): its report onto memory's observation bus, in its session and on
    // the turn that launched it; the learner reads it there.
    reported: ({ chainId, launchedBy, agentId, agentType, model, sentModel, task, report, calls }) =>
      memory.observe({ type: "subagent.report", chain: chainId, turn: memory.archive?.turnOfRequest(chainId, launchedBy) ?? null, id: agentId, agentType, model, sentModel, task, report, calls }),
    modelProblem: subagentModelProblem,
    modelGone: (name) => launchChecks().problem(name),
    workerProblem,
    workerProfile(name) {
      const cfg = config.get();
      const id = agentSessionOf(cfg, name);
      const up = id && findUpstream(cfg, id);
      if (!up || !id) return null;
      const bridge = destinationFor(up)?.agent;
      const history = bridge?.workerHistory?.bind(bridge);
      if (!bridge || !history) return null;
      const shared = up.acp?.shareWorkerHistory === true;
      const model = agentTurnModel(cfg, name)?.model;
      const label = up.acp?.account || up.name || id;
      let identity = accounts.view(id)?.identity;
      const stands = () => {
        const next = config.get();
        const u = findUpstream(next, id);
        return u?.type === up.type && agentSessionOf(next, name) === id && agentTurnModel(next, name)?.model === model &&
          (u.acp?.account || u.name || id) === label;
      };
      const current = () => stands() && (!identity || sameIdentity(identity, accounts.view(id)?.identity));
      return {
        upstream: id, account: label, stands, current,
        // Whose it is, not the folder it runs in: an account that took one of its own (app/codex-moved.js) is the same.
        key: () => createHash("sha256").update(JSON.stringify([id, identity?.kind, identity?.email, identity?.detail])).digest("hex"),
        history: () => history(up),
        async check() {
          if (!current()) throw new Error("The Codex account changed. Request this worker again.");
          await bridge.checkAccount(up);
          const seen = accounts.view(id);
          if (!seen?.identity || seen.signedOut) throw new Error(`Sign in to ${label} before starting this worker.`);
          if (!current()) throw new Error("The Codex account changed. Request this worker again.");
          identity = seen.identity;
        },
      };
    },
    modelFacts: subagentModelFacts,
    agentOf: (name) => agentSessionOf(config.get(), name),
    // A launch that names its model as a person says it (HarnessV4_Tasks E23): matched against the picker's models at
    // the provider named, with why it cannot run in words; the effort it runs at; and the list a launcher reads.
    chooseModel: async (name, provider, prefer = null, within = null) => chooseModelOf(name, provider, choiceBook(await modelBook.fresh()), { prefer, within }),
    effortOf: (model, wanted, asked) => effortOfModel(model, wanted, { cfg: config.get(), families: modelBook.now()?.families || [] }, { asked }),
    modelsRead: () => modelBook.fresh(),
    atProviderOf: (model, like) => modelAtProviderOf(config.get(), modelBook.now()?.families || [], model, like),
    modelList: async (ask, seats) => {
      const book = choiceBook(await modelBook.fresh());
      return modelListOf(ask, { ...book, problem: (name) => book.problem(name) || workerProblem(name) }, { seats });
    },
    mark: (chainId, m) => (memory?.archive?.hasChain(chainId) ? sessions.subagentMark(chainId, m) : null),
    // A team's own chat of an older Filament is kept to read, and one that is another machine's is read here: no work
    // starts there, nor a report goes into it.
    keptToRead: (chainId) => (chainRow(chainId)?.kind === "team" ? PAST_TEAM_WORDS : awayWhy(chatOwners, chainId)),
    // Parallelize tasks off: a sub-agent the chat's agent launches that may change files waits on a card for the person's
    // yes (held-launch.js, the owner's of 11-14).
    holdsWriters: holdsWritersNow,
    parallelFor,
    sameAccount: (chainId, model, answeredBy) => {
      const selected = effectiveOf(chainId)?.model?.name;
      if (!selected || selected === model) return true;
      return answeredBy === upstreamOfModel(config.get(), selected);
    },
    sameConversation: (chainId, turn, compaction) => {
      const archive = memory?.archive;
      const t = archive?.getTurn(turn);
      return !!archive && t?.chain_id === chainId && !t.meta?.rewound && !t.meta?.command &&
        archive.newestCompactionId(chainId) === compaction && !archive.turnAfter(chainId, turn);
    },
    // The chat's newest turn as the archive numbers it: a card for sub-agents that change files follows it (held-launch.js).
    newestTurn: (chainId) => {
      try {
        const n = memory?.archive?.newestTurnN?.(chainId);
        return typeof n === "number" && n > 0 ? n : null;
      } catch {
        return null;
      }
    },
    saveQueue: (chainId, list) => {
      if (memory?.archive?.hasChain(chainId)) sessions.saveSubagentQueue(chainId, list);
    },
    loadQueue: (chainId) => (memory?.archive?.hasChain(chainId) ? sessions.loadSubagentQueue(chainId) : []),
    // The agents the developer's newest message named, kept on the chat across a restart.
    keepHeard: (chainId, tags) => {
      if (memory?.archive?.hasChain(chainId)) memory.archive.mergeMeta(chainId, { heardAgents: tags });
    },
    heardKept: (chainId) => memory?.archive?.metaOf(chainId, ["heardAgents"])?.heardAgents || [],
    saveHeld: (chainId, list) => {
      if (memory?.archive?.hasChain(chainId)) sessions.saveSubagentHeld(chainId, list);
    },
    loadHeld: (chainId) => (memory?.archive?.hasChain(chainId) ? sessions.loadSubagentHeld(chainId) : []),
    saveThread: (chainId, thread, max) => {
      if (memory?.archive?.hasChain(chainId)) sessions.saveSubagentThread(chainId, thread, max);
    },
    loadThreads: (chainId, held) => (memory?.archive?.hasChain(chainId) ? sessions.loadSubagentThreads(chainId, held) : []),
    convoAtRest: (chainId, convo) => (memory?.archive?.hasChain(chainId) ? sessions.convoAtRest(convo) : null),
    forgetThread: (chainId, agentId) => {
      if (memory?.archive?.hasChain(chainId)) sessions.forgetSubagentThread(chainId, agentId);
    },
    threadsNamed: (agentIds) => memory?.archive?.threadsNamed(agentIds) ?? [],
    // A chat another machine's agents started (`meta.agentDevice`, which a chat made from it, or forked from it, keeps
    // too; a sub-agent's is its session's): it sends no sub-agent to a machine of this Filament's, and lists none —
    // under Full control too.
    agentsChat: (chainId) => agentDeviceOf(chainId) !== null,
    notOwn: (chainId) => notOwnAgents(agentDeviceOf(chainId)),
    visitorsChat: (chainId) => visitorOf(memory.archive, chainId) !== null,
    // The card such a chat is held to where one of their sub-agents works in it: its own sub-agents are too.
    heldTo: (chainId) => heldToOf(holdMetaOf(memory.archive, chainId)),
    // Such a chat whose device may not run without asking here (its grant `unasked` as it stands, or Full control,
    // which holds it): Filament runs no command task or check of it.
    agentsAsk: (chainId) => {
      const id = agentDeviceOf(chainId);
      return id !== null && !heldGrant(devices.get(id), "unasked");
    },
    // Such a chat whose device holds no Full control here (devices.js `fullControl`): it runs fenced, as turn.js reads it.
    agentsFenced: (chainId) => {
      const id = agentDeviceOf(chainId);
      return id !== null && !fullControl(devices, id);
    },
    // A deleted chat's helpers, as its delete noted them, and where they are looked for (the owner's of 11-09).
    goneHelpers: (chainId) => memory?.archive?.goneChains().get(String(chainId))?.helpers ?? [],
    folders: () => knownFolders(),
    // A picture one of the chat's agents drew, whole, for the agent that opens it (HarnessV4_DesignPass_Plan UX1): from
    // the turn that launched it, or from the session.
    visualCode: (chainId, d) => {
      if (!memory?.archive?.hasChain(chainId)) return null;
      try {
        const v = d.session ? sessions.sessionVisual(chainId, d.id) : sessions.turnVisual(chainId, Number(d.turn), d.id);
        return typeof v?.code === "string" ? v.code : null;
      } catch {
        return null;
      }
    },
    // The pictures drawn in the chats beside a chat — its flows' boxes an orchestrator runs, each a thread of the chat
    // marked with its box (flow-runner.js), and the teams an older Filament ran beside it — on their turns, or kept on
    // their chat, that the chat's agent opens by name as it opens its helpers' (HarnessV4_DesignPass_Plan, case 13), as
    // a flow's end names them. Read off the turns' rows: no turn's body is opened.
    besidePictures: (chainId) => {
      const a = memory?.archive;
      if (!a?.hasChain(chainId)) return [];
      /** Each flow's boxes, read once a lookup (`flowRunner.get` draws a flow whole): null where the flow is gone. @type {Map<string, any[] | null>} */
      const flows = new Map();
      /** A flow's box by its chat's mark, its name and its words: null where the flow is gone. @param {any} mark */
      const boxOf = (mark) => {
        const id = String(mark.id);
        if (!flows.has(id)) {
          try {
            flows.set(id, flowRunner?.get(chainId, id)?.steps.flatMap((s) => s.boxes) ?? null);
          } catch {
            flows.set(id, null);
          }
        }
        return flows.get(id)?.find((x) => x.id === mark.box) || null;
      };
      return [...a.besideOf(chainId), ...a.threadsOf(chainId).started].flatMap((/** @type {string} */ id) => {
        const kept = a.metaOf(id, ["beside", "flowBox", "visuals"]);
        const b = kept?.beside && typeof kept.beside === "object" ? kept.beside : null;
        const mark = !b && kept?.flowBox && typeof kept.flowBox === "object" ? kept.flowBox : null;
        if (!b && !mark) return [];
        // What it drew first: who drew it, and for what, only for a chat that drew any.
        /** @type {{ v: any, where: any, at: any }[]} */
        const drawn = [
          ...a.getTurns(id).flatMap((/** @type {any} */ t) => (Array.isArray(t.meta?.visuals) ? t.meta.visuals : []).map((/** @type {any} */ v) => ({ v, where: { turn: Number(t.n) }, at: t.started_at }))),
          ...(Array.isArray(kept?.visuals) ? kept.visuals : []).map((/** @type {any} */ v) => ({ v, where: { session: true }, at: 0 })),
        ].filter((x) => x.v?.id);
        if (!drawn.length) return [];
        const box = mark ? boxOf(mark) : null;
        const by = b ? `the ${String(b.name || b.team || "team")} team beside this chat` : `${box?.name || "a box"} in this chat's workflow`;
        const task = String(b ? b.ask || "" : box?.words || "");
        return drawn.map(({ v, where, at }) => ({ chain: id, d: { id: String(v.id), title: String(v.title || ""), bytes: Number(v.bytes) || 0, ...where }, by, task, at: Number(v.at) || Number(at) || 0 }));
      });
    },
    // Each exchange's end frees a slot a graph's task may wait for, and a graph task's end moves its task on.
    exchangeEnded: (o) => {
      // The watchers hear a sub-agent's report (the plan of 11-11), apart: theirs failing is no graph's, nor the graph's theirs.
      try {
        watchEvents?.subagentEnded({ chain: o.chainId, agent: o.agentId, ...o.ended });
      } catch (/** @type {any} */ e) {
        log("warn", `watchers: sub-agent ${o.agentId}'s end was not heard (${e?.message || e})`);
      }
      graphs.ended(o);
    },
    // The developer's apply of a sub-agent's work: a graph task's change that waited for its apply is done (10-28).
    workApplied: (o) => graphs.applied(o),
    // The agent's — or a lead's — apply of a graph task's change that waits for it: the graph's checked merge (11-02).
    taskApply: (o) => graphs.applyAsked(o),
    // A mark of a graph task's change as applied, brought in by hand: the graph's word on it (11-10), told as an apply.
    taskMark: (o) => graphs.markRefusal(o.chainId, o.agentId),
    // What any apply wrote stays the sub-agent's in Changes until committed, across a restart (10-29): a round of the
    // chat's newest turn in the repository's place, as git spells it, as its rounds are — the chat's own where it has
    // no turn yet — kept before the apply says itself, which awaits it (found reviewing the Changes tab, 10-29).
    appliedWrote: (o) =>
      placeOf(o.repo).then((at) => {
        if (at.place) memory?.recordApplied(o.chainId, { place: at.place, agent: o.agentId, own: o.paths, since: o.since });
      }, () => {}),
    // The rounds' clock, read by an apply before it writes: where another chat's rounds meet its window.
    clock: () => memory?.archive?.roundsNow() ?? Date.now(),
    // A graph task's change sent back to rebase goes back the graph's way (the Designer's of 10-27, built 10-28).
    rebaseTask: (o) => graphs.rebaseTask(o),
    // One sent back to rebase is due only while its graph task waits for it to go on (the Hunter's of 10-28).
    rebaseWaits: (chainId, agentId) => graphs.rebaseWaits(chainId, agentId),
    // A graph worker whose change waits for the developer's Apply is kept across a restart, as a helper is (10-28).
    waitsForYou: (chainId, agentId) => graphs.waitsForYou(chainId, agentId),
    // Another agent's report came for the agent while no turn ran: the chat goes on by itself to read it (10-28).
    reportWaits: (chainId) => wakeForReport(chainId),
    // A coding agent's launch names a task of its graph (10-28): its box shows who works on it.
    taskHelper: { refusal: (chainId, id) => graphs.helperRefusal(chainId, id), took: (chainId, id, helper) => graphs.helperTook(chainId, id, helper) },
    // A Hunter fired from a task of the graph keeps that task as the graph holds it (11-02).
    huntedTask: (chainId, id) => graphs.huntedTask(chainId, id),
    // A sub-agent that only reads may run the check of the graph task it looks at (x20), under the mode the chat's
    // running turn fixed, as Filament's own checks run.
    taskCheck: (chainId, id) => graphs.taskCheck(chainId, id),
    turnMode: (chainId) => graphs.turnMode(chainId),
    // A sub-agent its session's graph will still ask for outlives the registry's prune (the bug report's L9).
    holds: (chainId) => graphs.holds(chainId),
    // A flow the main agent drives In place (HarnessV4_OneAgent_Plan OA4): the chat's turn stays open until it ends.
    flowOwes: (chainId) => flowRunner?.drives(chainId) ?? null,
    flowDriven: (chainId) => !!flowRunner?.driven(chainId),
    // A worktree's folder does not exist before it is made: its nearest existing ancestor answers for it.
    folderProblem: (path) => {
      let p = resolve(path);
      while (!existsSync(p) && dirname(p) !== p) p = dirname(p);
      const v = folderVerdict(config.get(), p);
      return v.ok ? null : v.why;
    },
  });
  /** The turns the last stop cut off, given their work as memory opens (`openMemory`): the ones Filament goes on with (HarnessV3-TaskGraph-v2 TG2-D83). @type {import("./app/sessions/cut-turns.js").KeptTurn[]} */
  const keptAtStart = [];
  /** Whether the last clean stop's note was read: by memory's open, or by a stop that came before it did. */
  let noteRead = false;
  /** The chats a stop notes for the next start (`noteAtStop`). @type {Set<string>} */
  const notedAtStop = new Set();
  /** The ends of the cut turns' runs, not written yet (`keepCutTurns`): a data folder's that moves between machines alone. @type {(() => Promise<boolean>)[]} */
  const endsLater = [];
  /** There, the chats whose cut turn has not gone on yet, noted as a stop notes them; a stop's own note is left as it is. */
  const noteGoing = () => {
    if (lease && !draining) noteRunningAtStop(dataDir, keptAtStart.map((k) => k.chainId));
  };
  /**
   * The note a stop leaves the next start (TG2-D85): the chats whose harness turn runs now, the turns memory's open kept
   * and did not send on (`keptAtStart`), and the chats of the last stop's note where memory's open has not read it — a
   * stop during the open leaves the next start all of them. Called again, it adds what the open kept since. What the
   * running ones' coding agents wait on is kept on their chats, as it stands at each call.
   * @param {string[]} running
   */
  const noteAtStop = (running) => {
    for (const c of running) notedAtStop.add(c);
    for (const k of keptAtStart) notedAtStop.add(k.chainId);
    if (!noteRead) {
      noteRead = true;
      for (const c of takeRunningAtStop(dataDir, { keep: !!lease })?.chains || []) notedAtStop.add(c);
    }
    noteRunningAtStop(dataDir, [...notedAtStop]);
    if (memory.archive) keepAsksAtStop(memory.archive, runs, running);
  };
  /** What the start sent the chats whose turn a restart cut off (TG2-D83): each chat's outcome once its reply's head is
   *  in; none before the server listens. */
  let resumedAtStart = Promise.resolve(/** @type {any[]} */ ([]));
  /**
   * The chats owed a wake as Filament starts (`wakeSoon`, the nudge map of 11-10): gathered from the listen, as memory's
   * open settles what the last stop left, until the sweep after the cut turns went on (`sweepOwed`) — null before and
   * after — or `OWED_HOLD_MAX_MS` at most, should a cut turn take long to go on. @type {Set<string> | null}
   */
  let owedAtStart = null;
  /** The come-backs the chats kept as Filament last stopped, by chat, when each was due: the sweep's `staleWords` reads them. @type {Map<string, number>} */
  const comeBackAtStart = new Map();
  /**
   * What the start gave back to each chat that kept something as Filament last stopped (`restoreOwed`), by chat: each
   * item's id as it is told — what waited untold, its come-back, its idle check-in. The sweep weighs each chat
   * (`sweepOwed`), and its hold on one covers these alone. @type {Map<string, Set<string>>}
   */
  const restoredAtStart = new Map();
  /**
   * The chats whose driving goal's round their threads held as Filament last stopped (`goalHeld` in their meta,
   * sessions/service.js `goalAfterThreads`), read back as memory opens: the sweep decides each again (`sweepOwed`).
   * @type {Set<string>}
   */
  const goalsHeldAtStart = new Set();
  /**
   * The chats this start does not go on with, by chat: why, and what it gave back to each (`gave`; the review of
   * 11-11). The sweep weighs every chat the start gave something back to by the start's own rules (`startSkip`), and
   * those owed a wake now are skipped for it; but a come-back or an idle check-in armed again for later comes after the
   * sweep, and woke its chat all the same — with Go on after a restart off, in a chat the person left days ago. Held
   * here, what the start gave back waits untold for the chat's next turn, which carries it.
   * The hold covers what the start gave back, and nothing else (the review's second look: it held every wake, so a
   * letter another chat wrote hours later, a sub-agent's report, the person's Apply never woke the chat, though its
   * sender was told Filament wakes it): what comes for the chat since — `cameSince` — wakes it as it would any chat, and
   * what was held rides that turn. The hold goes as a turn takes the chat (`turnTook`), and as the person brings it back
   * from the archive (`unarchived`): either way the chat is theirs again. Switching Go on after a restart back on lets
   * go of nothing: it is a rule of the next start. @type {Map<string, { why: string, gave: Set<string> }>}
   */
  const heldAtStart = new Map();
  /**
   * The chats something came for between memory's open and the sweep (`wakeSoon`'s `fresh`): a letter or a report of
   * this run, not what the start settled of the last stop. The sweep holds none of them. @type {Set<string>}
   */
  const freshAtStart = new Set();
  /**
   * Whether something waits for a held chat's agent that the start did not give back: what came for it between memory's
   * open and the sweep, or an untold item that wakes it under an id the start never gave it — a command's end, a watch's
   * lines, a come-back set since. @param {string} chainId @param {{ gave: Set<string> }} held
   */
  const cameSince = (chainId, held) => freshAtStart.has(chainId) || untoldOf(chainId).some((x) => wakes(x) && !held.gave.has(x.id));
  /**
   * The chats a turn took from the start's begin to its sweep (`owedAtStart` set): a cut turn the start sent on, a
   * message of the person's that came first. Live already, the sweep holds none of them. @type {Set<string>}
   */
  const tookAtStart = new Set();
  turnTook = (chainId) => {
    heldAtStart.delete(chainId);
    if (owedAtStart) tookAtStart.add(chainId);
  };
  unarchived = (chainId) => {
    const held = heldAtStart.get(chainId);
    if (!held) return;
    heldAtStart.delete(chainId);
    log("info", `sessions: ${chainId}: the person brought it back from the archive, so the start's hold on it goes (${held.why}): what comes for its agent wakes it as it would any chat`);
  };
  /** What the start's sweep did with the chats it owed a wake: a test waits on it instead of on the clock. */
  let owedWokenAtStart = Promise.resolve(/** @type {{ chainId: string, woke: boolean, why?: string }[]} */ ([]));
  /**
   * A turn Filament sends a chat of its own accord: the chat's turns route on loopback, as the page sends its
   * copy's — streamed, so the head says at once whether it was taken, and read to its end, so the reply is never hung
   * up on. `turn`: the turn it became in that chat, as its head says it (`x-filament-turn`); null where it says none.
   * @param {string} chainId @param {Record<string, unknown>} body  what the turn is: a resume, a wake, a sync
   */
  const postOwnTurn = async (chainId, body) => {
    const key = (config.get().server?.inboundKeys || [])[0] || "";
    const r = await loopbackPost(`${selfBase()}/api/sessions/${encodeURIComponent(chainId)}/turns`, {
      headers: { "content-type": "application/json", "x-filament-ui": "1", "x-api-key": key },
      body: JSON.stringify({ ...body, stream: true }),
    });
    if (!r.ok) return { status: r.status, body: await r.json().catch(() => null) };
    void (async () => {
      try {
        for await (const _ of /** @type {any} */ (r.body)) void _;
      } catch {}
    })();
    return { status: r.status, body: null, turn: Number(r.headers.get("x-filament-turn")) || null };
  };
  /** The turn Filament sends a chat to go on with its cut turn (TG2-D83). */
  const postResume = (/** @type {string} */ chainId) => postOwnTurn(chainId, { by: "resume" });
  cardUnanswered = (chainId) => postOwnTurn(chainId, { by: "unanswered" });
  switchTurn = (chainId) => postOwnTurn(chainId, { by: "switch" });
  recoveryTurn = (id, source) => postOwnTurn(id, { by: "recovery", source });
  /** The turn Filament sends a chat as a background command ends (HarnessV4_Four_Plan E21, FO-D49). */
  const postWake = (/** @type {string} */ chainId) => postOwnTurn(chainId, { by: "wake" });
  // Another agent's report that came for the agent while no turn ran wakes the chat too (the owner's of 10-28). A chat it
  // lets go of with no turn sent has its work stretch weighed: it ends unless something still keeps it.
  const wakeOwed = (/** @type {string} */ session) => wakeDue(session) || subagents.reportsDue(session) || subagents.lettersDue(session);
  // A wake's turn that failed before its model did any work is tried again after 1, 5 and 15 minutes (wake.js
  // WAKE_AGAIN_MS); a test's own waits (test/wake-carried-back.test.js): the real ones everywhere else.
  const wakeAgainMs = Array.isArray(overrides.wakeAgainMs) ? overrides.wakeAgainMs.map(Number) : WAKE_AGAIN_MS;
  // Each chat whose own turn waits — a woken one that failed, or a wake or a goal's round nothing can take yet — is said
  // while it does, and when it no longer does, on the `turns` topic (`wake-again`), as an idle check-in is: the page says
  // when the chat is tried again.
  const wakesWaiting = () => {
    /** @type {Map<string, number>} */
    const at = new Map();
    for (const w of [...waker.waiting(), ...goalWaker.waiting()]) at.set(w.session, Math.min(w.until, at.get(w.session) ?? Infinity));
    return at;
  };
  const sayWaiting = (/** @type {string} */ chainId) => {
    const until = wakesWaiting().get(chainId);
    events.publish("turns", { type: "wake-again", chainId, wakeAgain: until ? { at: until } : null });
    sessions.stretchCheck(chainId);
  };
  const waker = createWaker({
    post: postWake,
    due: wakeOwed,
    attended: (session) => shellsAttended(session) || subagents.turnRuns(session),
    // A chat that waited to go on after a plan limit (sessions/account-recovery.js) goes on by itself no more once its wake
    // is given up, and its cut turn says so.
    idle: (session, left) => {
      if (left) sessions.cutLetGo(session, "Filament could not send the chat its next turn.");
      sessions.stretchCheck(session);
    },
    gaveUp: (session) => sessions.cutLetGo(session, "Filament tried again, and nothing in your Fallback order took the turn."),
    moved: sayWaiting,
    log,
    againMs: wakeAgainMs,
  });
  /** A chat's sub-agents at work stopped with its turn, where `subagents.stopWithTurn` is on. @param {string} chainId @param {string} from */
  const endAgents = (chainId, from) => {
    if (effectiveOf(chainId)?.subagents?.stopWithTurn !== true) return;
    for (const s of subagents.list(chainId)) if (s.status === "running") subagents.stop(s.id, { from });
  };
  /**
   * What follows every deliberate stop of a chat's turn, at each of its doors (sessions/turn-stop.js), `from` whose it was.
   * @param {string} chainId @param {string} [from]
   */
  const afterChatStop = (chainId, from = "harness") => afterStop(chainId, from, { memory, sessions, comeBack: cancelComeBack, wakes: { stop: (id) => (waker.letGo(id), goalWaker.letGo(id)) }, endAgents, waitsMoved });
  /**
   * How a coding agent's plan stops a chat's model now (core/agent-limits.js `planStop`), with the agent and the words
   * of what is spent: the model its agent is sent, by the one rule of the plan's windows — its own group's time where
   * the plan meters it apart. Null where it has room, or runs on no agent. @param {any} cfg @param {string} inner
   */
  const planStopOf = (cfg, inner) => {
    const up = agentSessionOf(cfg, inner);
    const stop = up ? planStop(accounts.view(up), agentTurnModel(cfg, inner)?.model) : null;
    return stop ? { ...stop, words: `${up}'s plan is spent${stop.whole ? "" : ` for ${stop.models.join(", ")}`}` } : null;
  };
  /**
   * What holds a chat's model back now, for the waker's next try at a turn of Filament's that failed before any work
   * (wake.js `ended`): every upstream its route tries held as a wall, until the first lifts by itself — an out's reset or
   * its hold's end, none for an account refused (`walledUntil`) —, or a coding agent's plan spent for it, until the model
   * is free again as its windows say (`planStopOf`); on the Fallback order, all of it (`orderHold`), `unknown` where a
   * connection has to be checked again first. Null where it can run.
   * @param {string} chainId @returns {{ until: number | null, why: string, unknown?: boolean } | null}
   */
  const wakeHold = (chainId) => {
    const cfg = config.get();
    const name = String(sessions.effectiveOf(chainId)?.model?.name || memory.archive?.chainHead(String(chainId))?.model || "").trim();
    const inner = parseAgentModel(name)?.model || name;
    if (!inner) return null;
    const order = sessions.orderHold(chainId);
    if (order !== undefined) return order;
    const wall = walledUntil(cfg, inner, wallFor);
    if (wall) return wall;
    const stop = planStopOf(cfg, inner);
    // A plan spent with no time to be free again said waits as any failure's tries do.
    return stop && typeof stop.freeAt === "number" ? { until: stop.freeAt, why: stop.words } : null;
  };
  /** …as far as it is known: a try waits only its own wait for what its start will check. @param {string} chainId */
  const knownHold = (chainId) => {
    const hold = wakeHold(chainId);
    return hold?.unknown ? null : hold;
  };
  wakeEnded = (chainId, kept, uncertain) => waker.ended(chainId, kept, uncertain ? { until: null, why: "Codex did not confirm delivery" } : kept ? null : knownHold(chainId));
  // What held a chat's model back may lift before its time — a provider's wall goes (a success there, a fix in Settings,
  // Reset on the Providers page), a coding agent's plan has room again, the person picks another model, edits the order or
  // approves a payment —: each chat whose wake waits out a hold is weighed again, and goes at the later of its own wait
  // and what holds its model now (wake.js `eased`). One that waits to go on after a plan limit goes on by what stands now
  // (`cutWeigh`): off the order, or on another model the person picked, it waits for them.
  const wakesEased = () => {
    for (const { session } of waker.waiting()) if (sessions.cutWeigh(session) && !wakeOwed(session)) waker.letGo(session);
    for (const by of [waker, goalWaker]) for (const w of by.waiting()) by.eased(w.session, wakeHold(w.session));
  };
  const stopEasingOnWalls = health.onWallLifted(wakesEased);
  const stopEasingOnPlans = accounts.onChange(wakesEased);
  config.onChange(wakesEased);
  events.subscribe("settings", wakesEased);
  /**
   * A wake asked for while Filament starts — from memory's open, where what the last stop left is settled, to the sweep
   * once the cut turns went on (`afterListening`) — waits for that sweep (sessions/owed-wakes.js, the nudge map of 11-10):
   * a sub-agent's report the stop cut, a come-back that came while Filament was not running. The sweep wakes them a few
   * seconds apart, not all at once on one account's quota, nor before the server can take their turns.
   * `fresh`: what came is of this run — another agent's report, a letter —, never what the start gave back.
   * @param {string} chainId @param {{ fresh?: boolean }} [o]
   */
  const wakeSoon = (chainId, { fresh = false } = {}) => {
    if (owedAtStart) {
      owedAtStart.add(chainId);
      // Memory's open settles the last stop — a cut sub-agent's report, a graph's word —, which is the start's to
      // weigh; what comes once it is open is new.
      if (fresh && opened) freshAtStart.add(chainId);
      return;
    }
    // …and one the start does not go on with is not woken later by what the start gave back to it — a come-back or an
    // idle check-in armed again, as its time comes —: that waits for its next turn. Anything else wakes it.
    const held = heldAtStart.get(chainId);
    if (!held || fresh || cameSince(chainId, held)) return waker.wake(chainId);
    log("info", `sessions: ${chainId}: what the start gave back to its agent waits for the chat's next turn, as Filament started and did not go on with it: ${held.why}`);
    sessions.stretchCheck(chainId);
  };
  const stopWaking = onShellWake((session) => wakeSoon(session));
  // The variables the person passes to commands whatever their names read like (`agentLoop.envPass`), read by the hands
  // at each command they start (hands.js `safeEnv`): a name written in Settings reaches the next one (r-hands, 11-12).
  const stopEnvPass = envPassFrom(() => config.get().agentLoop?.envPass);
  // Their values pasted in Filament, which the hands hand on and hide in what commands say, as every chat's redaction
  // hides them in what a coding agent's own shell says (passed-env.js, core/redact.js).
  const stopSealed = sealedFrom(() => commandSecrets.values());
  const stopHiding = hiddenFrom(() => sealedHider());
  // The person's own variables read once now, so a coding agent's first process finds them.
  void personEnvFresh();
  // Untold items past their cap go (hands.js UNTOLD_MAX): logged, as the agent is told at its next turn (the nudge map of
  // 11-10: they went silently) — once a run, as the first go: the rest are counted for that telling.
  const stopLogLost = onUntoldLost((session, agent, n) => log("warn", `sessions: ${session}: ${n} untold background item(s) of ${agent ? agent : "its main agent"} let go — more than the cap waited; more that go before its next telling are counted, not logged, and that telling says how many`));
  wakeForReport = (chainId) => wakeSoon(chainId, { fresh: true });
  // A driving goal's next round (core/goal-drive.js, the owner's of 11-05): sent once the turn whose end owed it lets
  // go of the chat, as a wake is — a turn of the person's that comes first takes it, and its own end decides again.
  // A round it gives up on is owed no more (`goalLetGo`): the end of the chat's next turn decides again.
  const goalWaker = createWaker({
    post: (chainId) => postOwnTurn(chainId, { by: "goal" }),
    due: (chainId) => sessions.goalOwed(chainId),
    attended: () => false,
    idle: (chainId, gaveUp) => sessions.goalLetGo(chainId, gaveUp),
    moved: sayWaiting,
    log,
    againMs: wakeAgainMs,
    words: { came: (chainId) => `a goal's next round is owed to ${chainId}`, waits: "the round is owed no more: the end of the chat's next turn decides again" },
  });
  goalRound = (chainId) => {
    // A round owed anew goes by what holds the chat's model now, not by what held an earlier one.
    goalWaker.eased(chainId, knownHold(chainId));
    goalWaker.wake(chainId);
  };
  roundWaits = (chainId) => goalWaker.waiting().some((w) => w.session === chainId);
  roundOver = (chainId) => void (roundWaits(chainId) && goalWaker.letGo(chainId));
  /**
   * What a wake or a goal round waited with, sent where it is still owed. → whether one was sent for. The start's hold
   * is the sweep's own to weigh (`sweepOwed`): the room made for a chat asks for it as it would any chat's.
   * @param {string} chainId
   */
  const wakeAnyOwed = (chainId) => {
    const owed = wakeOwed(chainId);
    if (owed) waker.wake(chainId);
    const goal = sessions.goalOwed(chainId);
    if (goal) goalWaker.wake(chainId);
    return owed || goal;
  };
  // …as room was made for the chat, where no message of the person's took it; and as Filament starts (`sweepOwed`).
  roomMade = wakeAnyOwed;
  // A chat's work stretch goes on while a turn that wakes its agent is on its way: the waker's, or its coding agent's own
  // (sessions/stretch.js) — never the waker's that waits out a failed turn's wait, which the stretch asks with `held:
  // false`. Its goal's next round the sessions count themselves, while it is owed.
  wakeComing = (chainId, o) => waker.coming(chainId, o) || bridge.ownComing(chainId);
  // …and is weighed as its commands start, end or are stopped: the person's Stop of the last wakes nobody, and ends it.
  // Filament's check-in on its idle agent follows them the same way (idle-wake.js `settle`).
  const stopWeighingStretches = onShellsChange((chainId) => {
    sessions.stretchCheck(chainId);
    idleWake.settle(chainId);
  });
  // …and its coding agent's own background shells too, which it counts with them.
  agentTasksMoved = (chainId) => void idleWake.settle(chainId);
  // The commands that run in the background, a chat's whole list at each start and end (HarnessV4_Background_Plan
  // E38-D4): on the `turns` topic, which every page hears, for the chat's status capsule and Now.
  const stopTellingCommands = onShellsChange((chainId) => events.publish("turns", { type: "commands", chainId, commands: commandsOf(chainId) }));
  // …and kept with the chat while they run (`runningRecord`), so that as Filament starts again its agent is told which
  // its stop ended. Filament's own stop below ends this first: what that stop ends stays in the record.
  memory.archive?.closeShellWindows();
  const stopShellWindows = onShellWindow((id, s) => {
    const archive = memory.archive;
    if (!archive) return;
    try {
      if (s.endedAt !== null) return archive.shellEnded(id);
      if (!archive.hasChain(s.owner.session)) return;
      const place = repositoryAbove(s.cwd);
      if (!place) return;
      // Keep the executable or package script, never an arbitrary argument list or environment.
      const label = /^\s*((?:npm|pnpm|bun|yarn)\s+run\s+[\w:.\-]+|[\w.\-]+)(?:\s|$)/.exec(s.command)?.[1] || "a background command";
      archive.shellStarted(id, s.owner.session, place, label, s.startedAt);
    } catch (/** @type {any} */ e) {
      log("warn", `background command ${id} could not be recorded for Undo (${e?.message || e})`);
    }
  });
  const stopKeepingCommands = onShellsChange((chainId) => {
    const rows = runningRecord(chainId);
    memory.archive?.mergeMeta(chainId, { shellsRunning: rows.length ? rows : undefined });
  });
  // A chat's come-back (agent/come-back.js) as it stands after each set, replace, Cancel, Stop and its time coming —
  // null once none waits (the Designer's of 10-27): on the same topic, for the chat's status capsule and Now.
  const stopTellingComeBacks = onComeBackChange((chainId) => {
    events.publish("turns", { type: "come-back", chainId, comeBack: comeBackOf(chainId) });
    if (!comeBackOf(chainId)) rests(chainId);
  });
  // What waits untold for a chat's agents and its come-back, kept with it as each changes (`keepOwed`, the nudge map of
  // 11-10). Filament's own stop below ends this first, as it ends the record of the commands.
  const stopKeepingUntold = onUntoldChange(keepOwed);
  const stopKeepingComeBacks = onComeBackChange(keepOwed);
  /**
   * Why no turn of Filament's own starts in a chat now, whatever came, or null: the rules the wake's gate refuses by at
   * any moment (sessions/service.js `turn`), asked here so the sweep says why and sends nothing — the person stopped its
   * newest turn, whose waiting line says their next message tells the agent, or archived it (`notByItself`, the one
   * rule the gates, the idle check-in and this ask). They hold a chat for as long as they last, with no hold kept here.
   * @param {string} chainId
   */
  const liveSkip = (chainId) => (sessions.stoppedNow(chainId) ? "the person stopped its newest turn" : sessions.notByItself(chainId));
  /**
   * Why the start does not go on with a chat it gave something back to (sessions/owed-wakes.js), or null — the rules of
   * the start alone, which weigh what a restart gives back and nothing that comes later: a chat a team had beside
   * another and a flow's orchestrator box go on only on the person's word (resume-cut.js `resumePlan`), the person turned off going on after
   * a restart, or left the chat over a day ago. What they hold of a chat is what the start gave back to it
   * (`heldAtStart`).
   * @param {string} chainId
   */
  const startSkip = (chainId) => {
    // A flow's box, and a chat a team had beside another, keep what any chat does — a come-back, a sub-agent's report —:
    // woken for them, it would go on by itself.
    const held = heldAtRestart(chainKeys(chainId, ["beside", "flowBox"]), flowGoesOn, chainId);
    if (held) return held;
    // The person turned off going on after a restart: nothing starts by itself then (FabeleHelper's of 11-10).
    if (config.get().sessions?.resumeAfterRestart === false) return "Go on after a restart is off";
    // A chat the person left over a day ago (owed-wakes.js `staleWords`): measured from their own message — where the
    // chat kept none, from its newest turn that Filament did not start by itself, and where it holds none of theirs (a
    // routine's run, an ask's), from when it began (`personLast`) —, and from a come-back it set.
    // One that waits for its plan's reset was left to go on by itself, and a week's window is as long as that takes.
    const cutAt = sessions.cutSince(chainId);
    return staleWords({ ...sessions.personLast(chainId), comeBackAt: Math.max(comeBackAtStart.get(chainId) || 0, cutAt), now: Date.now(), ...(cutAt && { maxAgeMs: OWED_CUT_AGE_MS }) });
  };
  /**
   * Why a chat the start owes a wake now is not woken at the sweep's turn for it, though the start goes on with it, or
   * null: the account its model runs on is out of quota — a wall its provider said (an earlier wake of the sweep's may
   * have just run into it), or a coding agent's plan spent for its model, as its plan's windows say (`planStopOf`). Its
   * timers armed again for later wake it as they come: the quota may be back by then. Not a chat that waits to go on after
   * a plan limit: its wake weighs the whole Fallback order as it goes, and waits out the reset. @param {string} chainId
   */
  const quotaSkip = (chainId) => {
    if (sessions.cutSince(chainId)) return null;
    const cfg = config.get();
    const name = String(sessions.effectiveOf(chainId)?.model?.name || memory.archive?.chainHead(String(chainId))?.model || "").trim();
    const inner = parseAgentModel(name)?.model || name;
    if (!inner) return null;
    const walled = walledProblem(cfg, inner, wallFor);
    if (walled) return `its account is out of quota (${walled})`;
    const stop = planStopOf(cfg, inner);
    return stop ? `its account is out of quota: ${stop.words}${stop.freeAt ? ` until ${new Date(stop.freeAt).toTimeString().slice(0, 5)}` : ""}` : null;
  };
  /** Why the start's hold keeps a chat from its wake, or null: held, with nothing new come for it. @param {string} chainId */
  const heldWhy = (chainId) => {
    const held = heldAtStart.get(chainId);
    return held && !cameSince(chainId, held) ? held.why : null;
  };
  /** Chats owed a wake woken one after another, those left alone that no turn of Filament's starts in now. @param {string[]} chats @param {string} [when] */
  const wakeEachOwed = (chats, when) =>
    wakeOwedAtStart({ chats, when, skip: (chainId) => liveSkip(chainId) ?? heldWhy(chainId) ?? quotaSkip(chainId), wake: wakeAnyOwed, stop: () => draining, log, staggerMs: Number.isFinite(Number(overrides.owedStaggerMs)) ? Number(overrides.owedStaggerMs) : OWED_STAGGER_MS });
  /**
   * Chats that came from another machine rest no more, a turn having begun in one that came with them (archive.js
   * `beginTurn`): each goes on with what it is owed, as it would where it came from — a first reply it owes, what
   * watches it, its wake, its goal's round or the one its threads held. That turn's own chat hears what it is owed in it.
   */
  memory.onArrivedGoOn = (chains) =>
    void new Promise((r) => setImmediate(r))
      .then(async () => {
        if (draining) return;
        for (const chainId of chains) {
          // The person went on with it, so a start that held it since holds it no more; a brief its start still owes goes.
          heldAtStart.delete(chainId);
          threads?.reconcile(chainId);
          threads?.released(chainId);
          routines?.released(chainId);
          guidance?.released(chainId);
        }
        await wakeEachOwed(chains.filter((chainId) => wakeOwed(chainId) || sessions.goalOwed(chainId)), "as a chat it came from another machine with went on");
        for (const chainId of chains) if (!draining) waitsMoved(chainId);
      })
      .catch((/** @type {any} */ e) => log("warn", `sessions: chats that came from another machine could not all go on (${e?.message || e}): what each is owed rides its next turn`));
  /** Chats another machine's as Filament started, given back nothing they were owed here. @type {Set<string>} */
  const awayAtStart = new Set();
  /**
   * Chats that are another machine's now, or this one's again (services/chat-owner.js). One given away waits for nothing
   * here: its come-back and its idle check-in went with it. One that is written here again goes on with what it is owed,
   * whose wakes were refused meanwhile: a move that was cancelled is nothing its agent or its threads can tell.
   * @param {string[]} chains
   */
  const chatsMoved = (chains) => {
    events.publish("turns", { type: "chat-owner", chainIds: chains });
    memory.onListMoved?.(chains);
    for (const chainId of chains)
      if (chatOwners.awayOf(chainId)?.standing === "given") {
        idleWake.cancel(chainId);
        cancelComeBack(chainId);
        forgetUntold(chainId);
      }
    const here = chains.filter((chainId) => !chatOwners.awayOf(chainId));
    if (!here.length) return;
    void new Promise((r) => setImmediate(r))
      .then(async () => {
        if (draining) return;
        for (const chainId of here) if (awayAtStart.delete(chainId)) restoreOwed(owedKeeper.kept(chainId), { ...givesBack, keepComeBack, log });
        await wakeEachOwed(here.filter((chainId) => wakeOwed(chainId) || sessions.goalOwed(chainId)), "as it is written on this machine again");
        for (const chainId of here) if (!draining) waitsMoved(chainId);
      })
      .catch((/** @type {any} */ e) => log("warn", `sessions: chats written on this machine again could not all go on (${e?.message || e}): what each is owed rides its next turn`));
  };
  /**
   * The chats Filament owes a wake as it starts (`wakeSoon`), woken one after another once the cut turns went on —
   * those a stop, the archive or a quota holds back skipped, said in the log (sessions/owed-wakes.js). Every chat the
   * start gave something back to is weighed by the start's own rules first, at once (`startSkip`): one it does not go
   * on with is held (`heldAtStart`), so its come-back or idle check-in armed again for later wakes nothing either; one
   * a turn took already — a cut turn the start sent on, the person's message — is live, and held by none. A held chat
   * something new came for meanwhile (`cameSince`) is woken at its turn all the same.
   * A goal's round its threads held as Filament stopped (`goalsHeldAtStart`) is decided again once the sweep woke what it
   * owed — the cut turns gone on, the threads owed a wake sent theirs —, so a thread is at work by what it does now: the
   * round goes where none is any more (their work ended while Filament was down), and stays held where one still is,
   * for that thread's end to release as ever. A chat the start does not go on with keeps it held, unless something came
   * for it since; one archived or stopped meanwhile is not woken (sessions/service.js `goalAfterThreads`). → each chat's
   * outcome, once those are decided too.
   */
  const sweepOwed = () => {
    const chats = [...(owedAtStart || [])];
    owedAtStart = null;
    const owedNow = new Set(chats);
    const goalsHeld = [...goalsHeldAtStart];
    goalsHeldAtStart.clear();
    for (const chainId of new Set([...chats, ...restoredAtStart.keys(), ...goalsHeld])) {
      if (tookAtStart.has(chainId)) continue;
      /** @type {string | null} */
      let why = null;
      try {
        why = startSkip(chainId);
      } catch (/** @type {any} */ e) {
        why = `what it stands on could not be read (${e?.message || e})`;
      }
      if (!why) continue;
      sessions.cutLetGo(chainId, "Filament restarted while the chat waited, and does not go on with it by itself.");
      heldAtStart.set(chainId, { why, gave: restoredAtStart.get(chainId) ?? new Set() });
      if (!owedNow.has(chainId)) log("info", `sessions: ${chainId} is not gone on with as Filament started: ${why}. What its timers bring as they come${goalsHeld.includes(chainId) ? ", and the goal's round its threads held," : ""} waits for the chat's next turn`);
    }
    restoredAtStart.clear();
    tookAtStart.clear();
    if (chats.length) log("info", `sessions: ${chats.length} chat${chats.length === 1 ? " was" : "s were"} owed a wake as Filament started: woken one after another`);
    return wakeEachOwed(chats)
      .then((out) => {
        // What each waits on said again and weighed, its held round first (`waitsMoved`: service.js `stretchWeigh`).
        for (const chainId of goalsHeld) if (!draining && !heldWhy(chainId)) waitsMoved(chainId);
        return out;
      })
      .finally(() => freshAtStart.clear());
  };
  /** Whether a turn holds a chat now. @param {string} chainId */
  const chatBusy = (chainId) => {
    const c = chainHeadOf(chainId);
    return !!c && !!sessionTurns.holder(c.key);
  };
  /**
   * Words of Filament's into a chat's running turn: the turn the lock names as the harness's, or, where it names none
   * yet, the chat's running turns that are the harness's own requests (`api: "session"` on their record) — a chat's
   * move holds no turn to tell; the first that takes the note, answered with its run and its id there. `as`: who it is
   * from where it is not Filament's own word — a watcher's guidance, with the watcher's title.
   * @param {string} chainId @param {string} text @param {{ from?: string, title?: string }} [as]
   */
  const chatSteer = (chainId, text, as = {}) => {
    const c = chainHeadOf(chainId);
    const holder = c ? sessionTurns.holder(c.key) : null;
    const ids =
      holder && holder.window !== "harness"
        ? []
        : holder?.requestId
          ? [holder.requestId]
          : runs.runningIn(chainId).filter((m) => usage.byId?.get(m.id)?.api === "session").map((m) => m.id);
    /** @type {{ ok: boolean, run?: string, id?: string, error?: string }} */
    let last = { ok: false, error: "no turn of Filament's runs in the chat now" };
    for (const id of ids) {
      const r = runs.steer(id, { kind: "note", text, from: as.from || FILAMENT, ...(as.title ? { title: as.title } : {}) });
      if (r.ok) return { ok: true, run: id, id: r.message.id };
      last = r;
    }
    return last;
  };
  // A sync from a project's Space (proposal_ux §4.14): on the person's Tell them (Tell the chats…), each lane's chat is
  // sent its message — a turn of Filament's own where the chat is at rest, a note into its running turn where its agent
  // takes words while it works, else once that turn ends, which the turn lock says (`onHolder` above). Each message names
  // the other chats as its chat's agent may read them (`space.apart`).
  spaceSync = createSpaceSync({
    store: spaceStore,
    projectOf: space.projectOf,
    nameOf: space.nameOf,
    apart: space.apart,
    log,
    reach: { busy: chatBusy, post: (chainId, text) => postOwnTurn(chainId, { content: [{ type: "text", text }], by: "sync" }), steer: chatSteer },
  });
  /**
   * The places of the repository a folder is in, as the Space's lanes read them: each worktree whole, a folder the fence
   * refuses said so, each looked at off the server's thread first — a chat's turn end reads them. @param {string} folder
   * @returns {Promise<{ ok: true, places: any[] } | { ok: false, error: string }>}
   */
  const projectPlaces = async (folder) => {
    const f = await allowedFolderSoon(config.get(), folder);
    if (!f.ok) return { ok: false, error: f.error };
    const wt = await worktreesOf(f.root);
    if (!wt.ok) return { ok: false, error: String(wt.error || "git could not read it") };
    const read = await fewAtOnce(wt.worktrees, async (w) => {
      const g = await allowedFolderSoon(config.get(), w.path);
      return readWorktree(w, { refused: g.ok || g.status === 404 ? null : g.error });
    });
    return { ok: true, places: read };
  };
  // What happened, filling itself (HarnessV4_Space_Plan SG-D4): as a chat of a project ends a turn, the project's places
  // are read and Filament writes what the chat finished and what the lanes did.
  spaceNews = createSpaceNews({
    store: spaceStore,
    chat: (chainId) => {
      const row = chainKeys(chainId, ["archived", "from"]);
      if (!row) return null;
      const p = row.project_id && row.project_id !== NO_PROJECT_ID ? String(row.project_id) : null;
      return { project: p, name: String(row.title || row.preview || "an untitled chat"), listed: LISTED_KINDS.includes(row.kind || "interactive") && !row.meta.archived, from: typeof row.meta.from?.space === "string" ? row.meta.from.space : null };
    },
    // A project as a handed chat's line names it in the Space it came from (A4): a Space of your own by its own name.
    nameOf: (project) => {
      try {
        return spaceStore.get(project).own?.name || memory.archive?.getProject(project)?.name || null;
      } catch {
        return null;
      }
    },
    folderOf: projectFolder,
    places: projectPlaces,
    chatsIn: (folders) => memory.chatsIn(folders),
    log,
  });
  // The lanes as the agents' space tool reads them (HarnessV4_AgentsSpace_Plan SA-D6), as the Space's page does: the
  // same places, each chat at work now as the places list says it (GW-D39), what each place changed as the page's files
  // read says it, fenced alike. The chats are those the asking chat's agent may read, as `chatsOf` names them: none whose
  // turns memory keeps to itself but its own, and none by the words of a turn kept apart (memory's `chatsIn`, `readFor`).
  const spaceLanes = createSpaceLanes({
    folderOf: projectFolder,
    checkouts: async (project, self) => {
      const id = memory.archive?.worktreeSetOf(self);
      if (!id) return null;
      const here = memory.archive?.worktreeProjectOf(self);
      if (!here || here.id !== project) throw new Error("This chat belongs to another project.");
      const run = await worktreeSets().ready(id, here.cwd);
      if (run.projectId !== project) throw new Error("This worktree set belongs to another project.");
      return { root: run.root, branch: run.branch, members: run.members.map(({ dest, base }) => ({ dest, base })) };
    },
    places: projectPlaces,
    chatsIn: (folders, self) => memory.chatsIn(folders, { readFor: self || "" }),
    filesOf: async (path) => {
      const f = await allowedFolderSoon(config.get(), path);
      if (!f.ok) return { path, ok: false, error: f.status === 404 ? "the folder is gone" : f.error, branch: null, base: null, ahead: null, commits: 0, files: [], more: 0 };
      return placeFiles(await branchOf(f.root), path);
    },
    atWork: () =>
      new Set([
        ...(sessionTurns.holders() || []).map((h) => memory.archive?.chainIdForKey?.(h.key)).filter(Boolean).map(String),
        ...(subagents.atWork?.() || []),
        ...[...agentTasks].filter(([, tasks]) => tasks.some((t) => AGENT_WORK.has(t.kind))).map(([chain]) => String(chain)),
      ]),
    lastAt: (chainId) => {
      const t = Number(chainHeadOf(chainId)?.last_at);
      return Number.isFinite(t) && t > 0 ? t : null;
    },
  });
  space.lanes = (project, self) => spaceLanes.read(project, self);
  // A thread on another machine (app/remote-threads.js): a chat of that machine's agents there, its stand-in here, and
  // its follower, which hands its letters to its lead and says what its lead waits on as its state there moves. A
  // project's first copy to a machine is asked once, whoever sends it: the sub-agents' record of those yeses is its own.
  remoteThreads = createRemoteThreads({
    remote: createRemoteAgents({ machines, copyOf: (repo) => remoteCopies.projectAt(repo), sourceSet: (root, id) => memory.archive ? worktreeSets().remoteSource(root, id) : Promise.resolve(null) }),
    sent: sendsKept(join(dataDir, "remote-sends.json")),
    sessions,
    archive: () => {
      if (!memory.archive) throw new Error(`no archive: threads need it. ${memory.archiveWhy()}`);
      return memory.archive;
    },
    letters,
    remove: (chainId) => memory.deleteSession(chainId),
    moved: (standIn) => threadWaitsMoved(standIn),
    // A thread's first reply there says its first turn failed: its lead has heard it.
    failTold: (standIn, turn) => {
      const lead = memory.archive?.threadsOf(standIn).from;
      if (lead) stillOpen.threadTold(lead, standIn, turn);
    },
    // What a page shows of it moved (its state there, its machine away, its work come onto its branch or refused): said
    // on the `turns` topic whole, so its row, its card in its lead's Threads pane and its own page draw it with no read.
    shown: (standIn) => {
      events.publish("turns", { type: "there", chainId: standIn, there: remoteThreads?.standIn(standIn) ?? null });
      const lead = memory.archive?.threadsOf(standIn).from;
      if (lead) stillOpen.threadMoved(lead);
    },
    depthOf: (chainId) => threads?.depthOf(chainId) ?? 0,
    self: () => machine.get().id,
    owedFile: join(dataDir, "remote-threads-owed.json"),
    log,
  });
  // Threads (app/threads.js): a chat's agent starts a linked chat, its brief posted as Filament's own turn.
  threads = createThreads({
    sessions,
    worktreeSets,
    archive: () => {
      if (!memory.archive) throw new Error(`no archive: threads need it. ${memory.archiveWhy()}`);
      return memory.archive;
    },
    registry: () => subagents,
    chatEffortOf: (model, wanted, asked) => chatEffortOf(model, wanted, { cfg: config.get(), families: modelBook.now()?.families || [] }, { asked }),
    postTurn: postOwnTurn,
    letters,
    // A thread started: a page showing its starter reads its cards of its threads again, the card of the threads its
    // turn started among them (the owner's design of 11-30, screen 6).
    started: (starterId, threadId) => {
      events.publish("turns", { type: "thread-cards", chainIds: [starterId] });
      sessions.threadInTurn(starterId, threadId);
    },
    remove: (chainId) => memory.deleteSession(chainId, { rollback: true }),
    // A project a start made, taken back with a thread that did not start once no chat is in it: as Delete project
    // takes one, its Space let go.
    dropProject: async (projectId) => {
      await memory.deleteProject(projectId);
      if (spaceStore.drop(projectId)) routines?.arm();
    },
    folderOk: (folder) => folderVerdict(config.get(), folder),
    modeOf: (model) => agentModeOf(config.get(), model),
    upstreamOf: (model) => upstreamOfModel(config.get(), model),
    // A thread's own worktree (the owner's design of 11-30), made as a flow's orchestrator box's is, its project's template
    // copied in.
    places: {
      own: (cwd, name, device) => ownWorktree(cwd, name, { refuse: (x) => newFolderRefusal(config.get(), x, { from: cwd }) || (device && !fullControl(devices, device) ? fencedFolder(x, device) : null) }),
      takeBack,
      template: (chatId, made) => copies.start(chatId, { from: made.place, to: made.folder, paths: sessions.worktreeTemplate(made.place).copy }),
      untemplate: (chatId, why) => copies.stop(chatId, why),
    },
    remote: remoteThreads,
    failTold: (leadId, threadId, turn) => stillOpen.threadTold(leadId, threadId, turn),
    agentCards: () => agentCards,
    ownAgents: ownDevice,
    agentsFolder: (folder, device) => (fullControl(devices, device) ? null : fencedFolder(folder, device)),
    modeRuns,
    parallelFor,
    log,
  });
  // A thread archived with its lead or alone, brought back, or detached (app/thread-archive.js; the owner's design of
  // 11-30, screen 8, and the owner's answers of 12-02): its own worktree's folder put away and made again, its branch
  // kept; whoever works in that folder, as a deleted chat's fork asks it (`dropForksOf`), keeps it.
  threadArchive = createThreadArchive({
    worktreeSets,
    archive: () => {
      if (!memory.archive) throw new Error(`no archive: threads need it. ${memory.archiveWhy()}`);
      return memory.archive;
    },
    cwdOf: (id) => {
      try {
        return sessions.launchInfo(id)?.cwd || null;
      } catch {
        return null;
      }
    },
    setArchived: (id, on) => memory.patchSessionSettings(id, { patch: { display: { archived: on } } }),
    unlink: (id) => {
      const done = memory.detachThread(id);
      // How deep it and its threads stand on other machines moved.
      remoteThreads?.agentsMoved();
      return done;
    },
    // A chat made a thread of another (the owner's of 12-19): what both leads wait on said again, and the pages showing
    // either read its cards of its threads again; its agent told whose thread it is, with its next message.
    attach: (id, lead) => memory.attachThread(id, lead),
    relinked: (done) => {
      remoteThreads?.agentsMoved();
      for (const lead of [done.lead, done.from]) if (lead) waitsMoved(lead);
      events.publish("turns", { type: "thread-cards", chainIds: [done.lead, ...(done.from ? [done.from] : [])] });
    },
    tell: (id, text) => subagents?.notice(id, { text, description: "made a thread of another chat" }),
    chatsIn: (folders) => memory.chatsIn(folders),
    projects: projectFolders,
    atWork: chatsAtWork,
    template: (chatId, made) => copies.start(chatId, { from: made.place, to: made.folder, paths: sessions.worktreeTemplate(made.place).copy }),
    untemplate: (chatId, why) => copies.stop(chatId, why),
    rest: (chatId, folder) => Promise.all([
      agentSelf.rest({ chainId: chatId, cwd: folder }),
      connectors.drop(`chain:${chatId}`, "its thread was archived"),
      agentLoop.rest(chatId),
      deps.lspPool?.close(folder),
    ]),
    log,
  });
  // A result handed on to a main chat's agent by what worked beside it — a flow's end message: into its running turn, or
  // a turn of Filament's own once the chat is free.
  handOn = createResultDelivery({
    sessions,
    registry: () => subagents,
    reach: { busy: chatBusy, post: (chainId, text) => postOwnTurn(chainId, { content: [{ type: "text", text }], by: "beside" }), steer: chatSteer },
    log,
  });
  /**
   * A project the archive no longer knows (HarnessV4_SpacesPlugins_Plan A5): its Space's routines and watches are paused,
   * not run. False while there is no archive to ask: nothing is paused on a guess.
   * @param {string} project
   */
  const projectGone = (project) => {
    try {
      return !!memory.archive && !memory.archive.getProject(project);
    } catch {
      return false;
    }
  };
  // A Space's routines (HarnessV4_Space_Plan S6): at a time the person switched on, a new chat of the project — read-only,
  // or in a worktree of its own where the routine writes, made as a flow's box makes one — its first message the
  // routine's words. Started once Filament listens (below): a run's turn goes on loopback.
  // A chat whose words are its own alone now (the plan of 11-11, its w5): memory keeps its turns to itself, or its
  // newest turn was kept apart. What happens in it is heard as a fact, with none of what it said, by any reader but
  // itself. One that cannot be read counts as such.
  const wordsOwn = (/** @type {string} */ chainId) => {
    try {
      return memory.keptToItself(String(chainId)) || !!memory.archive?.getTurns(String(chainId), { last: 1 })[0]?.meta?.apart;
    } catch {
      return true;
    }
  };
  const mcpEvents = createChatEvents({
    file: join(dataDir, "mcp-events.db"), events, memory, sessionTurns, usage, quiet: wordsOwn, watchLapse: sessions.asking, log,
  });
  // What a woken watcher reads past its events' lines (the plan of 11-11, its w5): a turn's ask, reply, notes and patch;
  // the chat's task graph and goal; a commit move's commits whole — for whoever reads it: nothing of a chat whose
  // words are its own, save to that chat.
  const packet = createPacket({
    turnOf: (chain, n, o) => sessions.turnRead(chain, n, o),
    graphOf: (chain) => {
      const goal = memory.goalFor?.(chain);
      const graph = memory.archive?.getChain?.(chain)?.meta?.graph || null;
      const live = goal && (goal.status === "active" || goal.status === "proposed") ? `The chat's goal (${goal.status}): ${goal.slice || goal.text}` : "";
      return [live, graph ? showText(graph) : ""].filter(Boolean).join("\n\n");
    },
    patchOf: (chain, n, o) => sessions.turnPatch(chain, n, o),
    commitsOf: async (place, from, to) => {
      const r = await commitsShown(place, from, to);
      if (!r.ok) throw new Error(r.error);
      return r.text;
    },
    postOf: (post) => webhookWatch?.postOf(post) ?? [],
    nameOf: (chain) => space.nameOf(chain),
    apart: (chain) => space.apart(chain),
    quiet: wordsOwn,
  });
  /** A project by its name, as a watcher's words say whose Space it is of. @param {string} project */
  const projectName = (project) => {
    try {
      return String(memory.archive?.getProject(project)?.name || project);
    } catch {
      return project;
    }
  };
  /**
   * Why a chat never takes a turn of a watcher's — its wake, its guidance —, or null: archived, the person put it away;
   * a client's own session, whose client owns its turns, so Filament starts none there; a team's own chat of an older
   * Filament, kept to read (core/legacy-teams.js `PAST_TEAM_WORDS`). @param {string} chain
   */
  const unwakeable = (chain) => {
    const row = chainRow(chain);
    const meta = row?.meta;
    return meta?.archived ? "it is archived"
      : chatOwners.awayOf(chain) ? "it is another machine's, or on its way there"
      : row?.kind === "team" ? "it is a team's own chat, kept to read since Teams became orchestrators"
      : meta && !meta.native ? "it is another client's own session, where Filament starts no turn"
      : null;
  };
  routines = createRoutines({
    spaces: spaceStore,
    sessions,
    mark: (chainId, meta) => memory.archive?.mergeMeta(chainId, meta),
    markTurn: (chainId, n, meta) => {
      const t = memory.archive?.getTurns(chainId, { from: n, to: n })[0];
      if (t) memory.archive?.mergeTurnMeta(t.id, meta);
    },
    postTurn: postOwnTurn,
    folderOf: (project) => {
      try {
        return memory.archive?.getProject(project)?.cwd || null;
      } catch {
        return null;
      }
    },
    places: {
      own: (cwd, name) => ownWorktree(cwd, name, { refuse: (x) => newFolderRefusal(config.get(), x, { from: cwd }) }),
      takeBack,
      template: (chatId, made) => copies.start(chatId, { from: made.place, to: made.folder, paths: sessions.worktreeTemplate(made.place).copy }),
      untemplate: (chatId, why) => copies.stop(chatId, why),
    },
    remove: (chainId) => memory.deleteSession(chainId),
    gone: projectGone,
    nameOf: projectName,
    // A run's chat reads the chat that pressed Run now, and the chat a watcher watches, as any other chat's agent does
    // (`space.nameOf`, `space.apart`).
    chatName: (chain) => space.nameOf(chain),
    apart: (chain) => space.apart(chain),
    // What it runs on (the owner's of 11-04): a model that cannot run now gives way to its Space's, and an effort is kept
    // as a chat keeps one.
    problemOf: (model) => subagentModelProblem(poolName(model)),
    chatModel: (model, effort) => chatEffortOf(model, effort, { cfg: config.get(), families: modelBook.now()?.families || [] }),
    // The watchers that ask by themselves follow each change of the routines (the plan of 11-11), and a guidance that
    // waited for its watcher's Resume, or for Pause all to go off, is looked at again.
    armed: () => {
      connectionWatch?.sync();
      commitWatch?.sync();
      fileWatch?.sync();
      scriptWatch?.sync();
      webhookWatch?.sync();
      guidance?.look();
    },
    packetOf: (_r, heard, reader) => packet.packetOf(heard, { reader }),
    unwakeable,
    log,
  });
  // The agents' space tool pauses a routine, runs one now and switches Pause all on as the page does (HarnessV4_AgentsSpace_Plan AS4).
  space.routines = routines;
  // What a watcher the person let guide writes to the chat it watches (the plan of 11-11, its w6): into that chat's
  // running turn as the watcher's note, as a turn of Filament's own where it is at rest, or kept in its Space until the
  // chat lets go (`onHolder` above, `roomMade`, a question's end below) — three at most for each message of the
  // person's there, the rest held for them in Needs you.
  guidance = createGuidance({
    spaces: spaceStore,
    sessions,
    letters,
    reach: { busy: chatBusy, steer: chatSteer, post: postOwnTurn },
    runOf: (chain) => {
      const m = chainKeys(chain, ["routine"])?.meta.routine;
      return m && typeof m === "object" && m.project && m.id ? { project: String(m.project), id: String(m.id) } : null;
    },
    projectOf: space.projectOf,
    projectName,
    nameOf: (chain) => space.nameOf(chain),
    apart: (chain) => space.apart(chain),
    unwakeable,
    log,
  });
  // The space tool's way to it: a watcher's woken agent sends its guidance through the routine action.
  space.guidance = guidance;
  const stopGuidanceBus = guidance.listen(events);
  // A question a turn paused on that ended with no answer's turn — it lapsed — lets no lock
  // go: a run it left under way ends there, and the watchers held back on that chat look again, as at a lock's letting go.
  // The threads its lead waits on follow, as they do a lock's letting go — a thread whose question ended works no more —,
  // and those it waits on itself: a chat whose own question ended waits on its threads again.
  const stopRoutinesAsks = events.subscribe("compactions", (/** @type {any} */ e) => {
    if (e?.type !== "question-over" || !e.chainId) return;
    routines?.released(String(e.chainId));
    guidance?.released(String(e.chainId));
    threadWaitsMoved(String(e.chainId));
    sessions.stretchWeigh(String(e.chainId));
  });
  // Filament's own events, to the watchers that pick them (the plan of 11-11, its w2). A chat's events wake none where it
  // is of no project, archived, a helper's, another machine's agents', or a routine's own run: no run wakes a watcher —
  // nor while a watcher's turn is at work in it (`hosted`). A chat whose words are its own alone is heard as what
  // happened, under the name its reader reads, with none of what it said (`apart`, `quiet`).
  const watching = createWatchEvents({
    store: spaceStore,
    heard: (project, id, evs) => /** @type {NonNullable<typeof routines>} */ (routines).heard(project, id, evs),
    chatOf: (chainId) => {
      const row = chainKeys(chainId, ["archived", "routine", "agentDevice"]);
      if (!row || row.meta.archived || row.meta.routine || row.meta.agentDevice) return null;
      if (![...LISTED_KINDS, "team"].includes(row.kind || "interactive")) return null;
      return { project: row.project_id && row.project_id !== NO_PROJECT_ID ? String(row.project_id) : null };
    },
    nameOf: (chain) => space.nameOf(chain),
    apart: (chain) => space.apart(chain),
    quiet: wordsOwn,
    // …nor while a watcher's guidance turn is at work in it: a turn that only answered guidance is not reviewed again.
    hosted: (chain) => !!routines?.hostOf(chain) || !!guidance?.hosting(chain),
    // The turn's writing rounds alone, as memory's `roundsOf` picks them: no tree is read for a count of files.
    roundsOf: (chainId, turn) => (memory.archive?.roundChanges(chainId, { turn }) || []).filter((r) => r.base !== "move"),
    log,
  });
  watchEvents = watching;
  const stopWatchingBus = watching.listen(events);
  const stopWatchingShells = onShellFailed((e) => watching.shellFailed({ chain: e.session, id: e.id, command: e.command, exit: e.code }));
  // A connection's read-only tool, asked on each watcher's schedule as the person approved it by switching it on (w4).
  const asking = createConnectionWatch({
    store: spaceStore,
    heard: (project, id, evs) => /** @type {NonNullable<typeof routines>} */ (routines).heard(project, id, evs),
    ask: (project, tool, signal) => spaceToolsNow().ask(project, tool, signal),
    log,
  });
  connectionWatch = asking;
  // When a chat's work is its own, kept once for every watcher source that must not hear the chat it would wake: each
  // run's calls and the turns' lock off the bus, the commands in the background from the hands.
  const ownTimes = createOwnTimes({ log });
  const stopWatchingTurns = ownTimes.listen(events);
  const stopWatchingCommands = onShellsChange((chainId) => {
    ownTimes.shells(chainId, runningShellsOf(chainId));
    if (setsBusy.has(chainId)) void dropForks([chainId], { busy: true });
  });
  /**
   * A project's folders, which a commit watcher's place is held to (app/watchers/commits.js `placeAmongSoon`): its own
   * first, then those its layer adds for its chats to read (`loop.addedFolders`, judged as a chat's are) and the
   * worktrees of its repository the fence allows, as the lanes read them. None where it has no folder.
   * @param {string} project @returns {Promise<string[]>}
   */
  const watchFolders = async (project) => {
    const own = projectFolder(project);
    if (!own) return [];
    /** @type {string[]} */
    let added = [];
    try {
      const listed = memory.archive?.projectSettings(project)?.loop?.addedFolders;
      const named = (Array.isArray(listed) ? listed : []).filter((f) => typeof f === "string" && f.trim() && !shareKeptOut(config.get(), f.trim()));
      // Each asked off the server's thread first, where the fence below would stat it (x54, the hunt on x34): one that
      // does not answer, or is not there, is not followed; one the folder rules keep out is never asked.
      const there = await Promise.all(named.map((f) => folderThere(f.trim())));
      added = addedFoldersOf(config.get(), named.filter((_, i) => there[i] === true)).folders;
    } catch {
      // The project's settings could not be read: none added, so a place there is not followed.
    }
    const wt = await worktreesOf(own);
    const paths = wt.ok ? wt.worktrees.map((w) => w.path) : [];
    const fenced = await Promise.all(paths.map((p) => allowedFolderSoon(config.get(), p)));
    const trees = paths.filter((_, i) => fenced[i].ok);
    return [own, ...added, ...trees];
  };
  // What a watcher's trigger names, checked as an agent proposes it (the space tool): a commit's place a folder of the
  // project, a connection's tool one its chats have that its server marks read-only.
  space.placeIn = async (project, place) => placeAmongSoon(await watchFolders(project), place);
  space.toolReads = (project, tool) => spaceToolsNow().askable(project, tool);
  // A branch's new commits, within moments of each, caught up after a restart from where each watcher last looked (w3);
  // never a watcher's own: a commit made in its repository while a command of a routine's run, or of the chat it wakes,
  // ran there, as the keeper has it.
  const committing = createCommitWatch({
    store: spaceStore,
    heard: (project, id, evs) => /** @type {NonNullable<typeof routines>} */ (routines).heard(project, id, evs),
    folderOf: projectFolder,
    // A place kept is followed only where it is a folder of its project, as one proposed is taken only so.
    foldersOf: watchFolders,
    chatOf: (chain) => {
      const row = chainKeys(chain, ["routine"]);
      if (!row) return null;
      return { run: !!row.meta.routine, folder: memory.archive ? sessions.launchInfo(chain)?.cwd || null : null };
    },
    own: ownTimes,
    log,
  });
  commitWatch = committing;
  // A folder's files that appear, change or go, heard once they are still and caught up after a restart by their times
  // (v2-a); never a watcher's own: a file written by a routine's run, or by the chat it wakes, as the keeper has it.
  const filing = createFileWatch({
    store: spaceStore,
    heard: (project, id, evs) => /** @type {NonNullable<typeof routines>} */ (routines).heard(project, id, evs),
    folderOf: projectFolder,
    foldersOf: watchFolders,
    chatOf: (chain) => {
      const row = chainKeys(chain, ["routine"]);
      if (!row) return null;
      return { run: !!row.meta.routine, folder: memory.archive ? sessions.launchInfo(chain)?.cwd || null : null };
    },
    own: ownTimes,
    log,
  });
  fileWatch = filing;
  // A program of the project as a watcher's trigger (v2-c): approved by its content at the person's Switch on, kept up
  // while its watcher is on and checked against that approval before each start, each line it prints an event. It runs
  // as the person, outside any chat's permission mode; the app secrets it names are those the project's kept apps were
  // handed, in its environment alone.
  const scripting = createScriptWatch({
    store: spaceStore,
    heard: (project, id, evs) => /** @type {NonNullable<typeof routines>} */ (routines).heard(project, id, evs),
    folderOf: projectFolder,
    secretsOf: appSecretsOf({ kept: () => spaceStore.keptDashboards(), values: (app) => appSecrets.values(app) }),
    log,
  });
  scriptWatch = scripting;
  // A program's posts to a watcher's own address (v2-b): the address made as the person switches the watcher on, kept
  // beside the Spaces and never in one; its door is the front door's `/watch/`.
  const posting = createWebhookWatch({
    store: spaceStore,
    hooks: createWatchHooks({ dataDir, encrypt: () => config.get().server?.encryptSecrets !== false, log }),
    heard: (project, id, evs) => /** @type {NonNullable<typeof routines>} */ (routines).heard(project, id, evs),
    base: selfBase,
    log,
  });
  webhookWatch = posting;
  // An app's ask run in the background (the owner's of 11-04): a read-only chat of its Space on the Space's model, on the
  // person's press — its sheet's Run it, or Settings › Space's "Run it at once".
  spaceAsks = createSpaceAsks({
    spaces: spaceStore,
    sessions,
    postTurn: postOwnTurn,
    // Its chat marked as an ask's run (`meta.ask`), which its first turn's gate reads (sessions/service.js).
    mark: (chainId, meta) => memory.archive?.mergeMeta(chainId, meta),
    asked: (chainId) => memory.archive?.metaOf(chainId, ["ask"])?.ask ?? null,
    folderOf: (project) => {
      try {
        return memory.archive?.getProject(project)?.cwd || null;
      } catch {
        return null;
      }
    },
    nameOf: (project) => {
      try {
        return String(spaceStore.get(project).own?.name || memory.archive?.getProject(project)?.name || project);
      } catch {
        return project;
      }
    },
    problemOf: (model) => subagentModelProblem(poolName(model)),
    chatModel: (model, effort) => chatEffortOf(model, effort, { cfg: config.get(), families: modelBook.now()?.families || [] }),
    remove: (chainId) => memory.deleteSession(chainId),
    log,
  });
  // Spaces of your own (HarnessV4_SpacesPlugins_Plan A1, A2): a Space that belongs to no project, made as a project
  // whose folder Filament makes for it; what its chats may read is its layer's.
  const ownSpaces = createOwnSpaces({ spaces: spaceStore, memory, config, routines, taskNotes, log });
  // Everything (the owner's of 10-30): the folder of Filament's own, and its project, a chat outside any project works in.
  const everything = createEverything({ dataDir, memory, config });
  // Where a plugin is on (B3, B5): your defaults', a project's or a chat's `plugins.on`, through each layer's writer.
  const ownName = (/** @type {string} */ id) => {
    try {
      return spaceStore.get(id).own?.name || null;
    } catch {
      return null;
    }
  };
  const pluginPlaces = createPluginPlaces({ sessions, memory, config, ownName });
  // Where a skill is on (HarnessV4_Skills_Plan S1-6): the same places, `skills.on`.
  const skillPlaces = createSkillPlaces({ sessions, memory, config, ownName });
  // The connectors' picker (the owner's word of 10-26): the marketplaces' plugins that bring an MCP server, Add one in a
  // press; what each brings looked at in the background and kept in the data folder.
  const connectorCatalogue = createConnectorCatalogue({ dataDir, sources: pluginSources, plugins, places: pluginPlaces, log });
  // Flows beside a chat (HarnessV4_Flow_Plan F3, F4; HarnessV4_OneAgent_Plan OA3): the person's agents and teams in
  // steps, designed by the main agent after /flow or drawn by hand, each box handed the results of the boxes it needs;
  // kept in Filament's data folder, a file a chat. A flow a restart cut waits for the person's Go on (FL-D19); its holds
  // come to find them as alerts.
  // A box an older Filament kept as a team's runs the orchestrator that team moved onto (app/teams-moved.js).
  const savedFlows = createSavedFlows({ dataDir, log, movedTeams: () => movedTeams(dataDir, log) });
  const flowStore = createFlowStore({ dir: dataDir ? join(dataDir, "flows") : null, log, movedTeams: () => movedTeams(dataDir, log) });
  const flows = createFlowRunner({
    worktreeSets,
    store: flowStore,
    archive: () => {
      if (!memory.archive) throw Object.assign(new Error(`no archive: flows need it. ${memory.archiveWhy()}`), { status: 409 });
      return memory.archive;
    },
    registry: () => subagents,
    results: () => handOn,
    sessions,
    afterStop: afterChatStop,
    roster: () => ({
      // Worker agents and orchestrators both join Flows; a box naming a team runs the orchestrator it moved onto.
      cards: agentCards.list().map((c) => ({ tag: c.tag, name: c.name, goodFor: c.goodFor, may: c.may, meta: !!c.meta, models: c.models, efforts: c.efforts })),
      moved: movedTeams(dataDir, log),
    }),
    postTurn: postOwnTurn,
    places: {
      own: (cwd, name) => ownWorktree(cwd, name, { refuse: (x) => newFolderRefusal(config.get(), x, { from: cwd }) }),
      bring: (made) => bringUncommitted(made.place, made.folder, made.commit),
      takeBack,
      template: (chatId, made) => copies.start(chatId, { from: made.place, to: made.folder, paths: sessions.worktreeTemplate(made.place).copy }),
      untemplate: (chatId, why) => copies.stop(chatId, why),
      here: (folder) => !!folder && existsSync(folder),
    },
    remove: (chainId) => memory.deleteSession(chainId),
    chatEffortOf: (model, wanted, asked) => chatEffortOf(model, wanted, { cfg: config.get(), families: modelBook.now()?.families || [] }, { asked }),
    modeOf: (model) => agentModeOf(config.get(), model),
    upstreamOf: (model) => upstreamOfModel(config.get(), model),
    events,
    alert: (text, key) => pushAlert("flow", text, key),
    log,
    saved: savedFlows,
    here: (folder) => !!folder && existsSync(folder),
    // A chat with no folder has nothing to count; one whose folder is gone is a count that failed, said in git's words.
    uncommittedOf: async (chainId) => {
      const info = sessions.launchInfo(chainId);
      const cwd = info?.cwd;
      if (info?.worktreeSet && cwd) {
        const run = await worktreeSets().ready(info.worktreeSet, cwd);
        const rows = await fewAtOnce(run.members, (m) => leftBehind(m.dest));
        let count = 0;
        for (const row of rows) {
          if (!row.ok) return row;
          if (row.count == null) return { ok: false, error: "A repository no longer has a checkout." };
          count += row.count;
        }
        return { ok: true, count };
      }
      return cwd ? leftBehind(cwd) : { ok: true, count: null };
    },
  });
  flowRunner = flows;
  /** The open under way, until it ends: a stop waits for it before it closes memory. @type {Promise<boolean> | null} */
  let openingNow = null;
  /**
   * Set by a stop once it has waited for an open under way (its end, or 3 s), before it notes the turns the open kept
   * and closes memory: from then on the open keeps no turn and settles nothing more, and what it has not settled stays
   * on disk for the next start.
   */
  let memoryClosing = false;
  /** How many sub-agent runs, left open with an end that could not be written, a chat keeps that it was told of. */
  const LEFT_OPEN_TOLD = 50;
  /** How long the programs of a Filament whose data folder another machine took have to end before it does. */
  const ABANDON_MS = 5000;
  /** What gives a chat back what it is owed (sessions/owed-wakes.js `restoreOwed`): as Filament starts, and as one comes from another machine. */
  const givesBack = {
    keepUntold,
    restoreIdle: (/** @type {string} */ chainId, /** @type {import("./app/sessions/idle-wake.js").KeptIdleWake} */ k) => idleWake.restore(chainId, k),
    oweGoal: (/** @type {string} */ chainId) => sessions.oweGoal(chainId),
    kept: keepOwed,
  };
  // A chat's package, for one that goes on on another machine or came from one, which is taken up here as it is settled.
  const chatPackages = createChatPackages({
    archive: () => /** @type {import("./services/memory/archive.js").Archive} */ (memory.archive),
    results,
    notes: taskNotes,
    artifacts: artifactStore,
    flows: flowStore,
    reread(chainId) {
      subagents.chatArrived(chainId);
      sessions.forgetKeptTexts(chainId);
    },
    machine: () => machine.get().name,
    me: () => markOf(group.key()),
    apart: (chainId) => memory.keptToItself(chainId) || !!chainKeys(chainId, ["namedApart"])?.meta.namedApart,
    modelAway: (name) => modelAway(config.get(), name),
    arrived: createChatArrival({
      archive: () => /** @type {import("./services/memory/archive.js").Archive} */ (memory.archive),
      memory,
      forgetAgents: (chainId) => sessions.forgetAgentsOf(chainId),
      kept: (chainId) => owedKeeper.kept(chainId),
      graphs,
      flows: () => flows,
      threads: () => threads,
      keepComeBack,
      give: givesBack,
      log,
    }),
  });
  /**
   * Memory opens once Filament listens (`start`), and what the last stop left is settled with it, in this order; the
   * run files are read off the event loop. Each request that reads memory waits for its end at the front door
   * (`opening`): none reads the archive before it is open, or a chat before what the stop cut is settled in it. Nothing
   * opens once a stop is asked for, and an open still going when a stop has waited for it settles nothing more
   * (`memoryClosing`): what it has not settled stays on disk for the next start. → whether it went over every run the
   * last process left open, the sub-agents' and the turns': false where a stop cut it short or a scan failed, and the
   * run log's sweep keeps those files for a start that does.
   */
  const openMemory = async () => {
    if (draining) return false;
    if (lease && safeCopies) {
      const open = await safeCopies.beforeOpen();
      if (draining || memoryClosing) return false;
      if (!open) {
        memory.archiveError = "its database could not be put back where it was after the machine before died; Filament's log says why, and the next start tries again";
        return false;
      }
      safeCopies.start();
      lease.opens();
      memory.shut = false;
    }
    try {
      memory.start();
      if (safeCopies?.engineAnew()) memory.engineAnew();
      sessions.moveProject.restore(everything);
    } catch (/** @type {any} */ e) {
      log("warn", `memory: could not start: ${e.message}`);
    }
    // On a drive that goes to a machine started anew, what the last one left is settled by a start whose archive opens.
    if (lease && !memory.archive) return false;
    // Each chat a team led runs as the orchestrator that team became, once, and the left bar's card says what moved
    // (app/teams-moved.js, `ui.notices.teamsMoved`).
    if (memory.archive)
      try {
        moveTeamChats({ dataDir, archive: memory.archive, patch: (id, patch) => memory.patchSessionSettings(id, { patch }, { via: "teams became orchestrators" }), log });
        teamsNotice({
          dataDir,
          hand: (lines) => {
            const next = structuredClone(config.get());
            next.ui = { ...next.ui, notices: { ...next.ui?.notices, teamsMoved: lines } };
            config.set(next);
            config.save();
          },
        });
      } catch (/** @type {any} */ e) {
        log("warn", `teams moved: the chats teams led could not move onto orchestrators (${e?.message || e}): the next start tries again`);
      }
    // The chats and projects that named a Cursor model, by Grok Build / Cursor's names, once; the log says what moved
    // (app/cursor-moved.js).
    if (memory.archive)
      try {
        const via = { via: "Cursor became Grok Build / Cursor" };
        moveCursorChats({
          dataDir,
          archive: memory.archive,
          cfg: () => config.get(),
          patch: (id, change) => memory.patchSessionSettings(id, change, via),
          patchProject: (id, change) => memory.patchProjectSettings(id, change),
          log,
        });
      } catch (/** @type {any} */ e) {
        log("warn", `cursor moved: the chats on Cursor could not move onto Grok Build / Cursor (${e?.message || e}): the next start tries again`);
      }
    // Those that named a model of a Codex account that went, once (app/codex-moved.js).
    if (memory.archive)
      try {
        const via = { via: "one Codex account" };
        moveCodexChats({
          dataDir,
          archive: memory.archive,
          cfg: () => config.get(),
          patch: (id, change) => memory.patchSessionSettings(id, change, via),
          patchProject: (id, change) => memory.patchProjectSettings(id, change),
          log,
        });
      } catch (/** @type {any} */ e) {
        log("warn", `codex moved: the chats' Codex models could not move (${e?.message || e}): the next start tries again`);
      }
    // A Space whose project was deleted before its Space went with it (A5): what runs by itself there is paused once the
    // archive is open to say which projects are known, and before the watches are armed, so nothing fires where nobody
    // sees it — the routines start later, after this (found by the Hunter on A5: the watches looked first).
    for (const p of spaceStore.projects())
      try {
        if (!memory.archive || memory.archive.getProject(p)) continue;
        const n = spaceStore.pauseGone(p);
        if (n) log("info", `spaces: paused ${n} thing${n === 1 ? "" : "s"} that ran by itself in the Space of ${p}: its project is gone`);
      } catch (/** @type {any} */ e) {
        log("warn", `spaces: the Space of ${p}, whose project is gone, could not be paused (${e?.message || e})`);
      }
    try {
      dashboards.start();
    } catch (/** @type {any} */ e) {
      log("warn", `dashboards: their watches could not be armed (${e?.message || e})`);
    }
    // BUG-26's crash case: a stop that never ran (a crash, a killed process) cut no sub-agent and told no session. A
    // sub-agent run left open on disk died with that process: its session hears it once, and its run's end is written,
    // so the next start finds nothing to tell. A run whose end cannot be written (runs kept in memory alone, a file that
    // refuses the write) is found again at each start: its chat keeps the runs it has had its word on (`leftOpenTold`) —
    // told then, or found told already (a notice a graceful stop left) — so it hears each once, and the run log's sweep
    // removes the file in time. Each run is settled on its own.
    let wentOver = true;
    /** @type {import("./services/runs.js").OpenRun[]} */
    let left = [];
    try {
      left = await runs.openOnDisk("subagent");
    } catch (/** @type {any} */ e) {
      wentOver = false;
      log("warn", `sub-agents: the runs left open by the last stop could not be read (${e.message})`);
    }
    if (memoryClosing) return false;
    for (const o of left)
      try {
        const chain = String(o.meta?.chain ?? "");
        const told = chain ? memory.archive?.metaOf(chain, ["leftOpenTold"])?.leftOpenTold : null;
        const toldBefore = Array.isArray(told) && told.map(String).includes(o.id);
        if (!toldBefore) subagents.orphaned({ runId: o.id, chainId: chain || null, brief: o.brief, agentId: o.meta?.subagent ?? null, rounds: o.rounds });
        if (!(await runs.closeOnDisk(o.id, { status: "aborted", summary: { error: LEFT_OPEN } })) && chain && !toldBefore) memory.archive?.appendMeta(chain, "leftOpenTold", o.id, LEFT_OPEN_TOLD);
      } catch (/** @type {any} */ e) {
        log("warn", `sub-agents: the run ${o.id} the last stop left open could not be settled (${e.message})`);
      }
    // The run here of a sub-agent an earlier Filament ran on another machine, left open as it stopped, is ended: none
    // follows it any more.
    try {
      for (const o of await runs.openOnDisk("remote-subagent")) await runs.closeOnDisk(o.id, { status: "aborted", summary: { error: LEFT_OPEN } });
    } catch (/** @type {any} */ e) {
      log("warn", `sub-agents: the runs on other machines the last stop left open could not be ended (${e.message})`);
    }
    // A turn that process cut off left its work in its run log alone: its turn gets it, and its run's end is written
    // (HarnessV4_Tasks A2), so the session's next message reads the turn with its work. None is kept once a stop has
    // waited for the open (`memoryClosing`).
    try {
      const cut = await keepCutTurns({ runs, archive: memory?.archive ?? null, log, onKept: (k) => keptAtStart.push(k), stop: () => memoryClosing, diedAt: lease?.left && !lease.left.clean ? lease.left.lastAt : null, endsLater: lease ? endsLater : null, redactOf: (id) => redactorOf(effectiveOf(id)?.privacy?.redact) });
      if (cut.kept) log("info", `sessions: ${cut.kept} turn${cut.kept === 1 ? "" : "s"} the last stop cut off got the work the run log holds of ${cut.kept === 1 ? "it" : "them"}`);
    } catch (/** @type {any} */ e) {
      wentOver = false;
      log("warn", `sessions: the turns the last stop cut off could not be settled (${e.message})`);
    }
    if (memoryClosing) return false;
    // A clean stop's turns (TG2-D85): its drain refuses every new model call, so a turn between rounds failed rather than
    // being cut. The chats it noted whose newest turn has no reply go on too; a chat both found goes on once. A stop
    // that came first read the note already, and left it for the next start (`noteAtStop`).
    try {
      if (!noteRead) {
        noteRead = true;
        const noted = takeRunningAtStop(dataDir, { keep: !!lease });
        if (noted) keptAtStart.push(...stoppedTurns({ archive: memory?.archive ?? null, runs, chains: noted.chains }));
      }
    } catch (/** @type {any} */ e) {
      log("warn", `sessions: the turns the last clean stop noted could not be read (${e.message})`);
    }
    // What the chats were owed a wake for as Filament last stopped (sessions/owed-wakes.js, the nudge map of 11-10): given
    // back before any turn can begin — what waited untold, each come-back and idle check-in, a goal's round —, and the
    // chats owed one now wait for the sweep once the cut turns went on (`sweepOwed`). Read before the restart's word of
    // its commands is told below: that word is kept with the chat over what it kept, and wakes nothing.
    if (memory.archive)
      try {
        const rows = owedKeeper.kept().filter((r) => chatOwners.awayOf(r.chainId)?.standing !== "given" || !awayAtStart.add(r.chainId));
        for (const r of rows) {
          // Each by the id it is told under: an idle check-in's is its timer's (idle-wake.js `fire`).
          restoredAtStart.set(r.chainId, new Set([...r.owed.untold.map((x) => x.id), ...(r.owed.comeBack ? [r.owed.comeBack.id] : []), ...(r.owed.idle ? [`idle-${r.owed.idle.id}`] : [])]));
          if (r.owed.comeBack) comeBackAtStart.set(r.chainId, r.owed.comeBack.at);
          if (r.held) goalsHeldAtStart.add(r.chainId);
        }
        const owed = restoreOwed(rows, { ...givesBack, keepComeBack, log });
        for (const chainId of owed) wakeSoon(chainId);
      } catch (/** @type {any} */ e) {
        log("warn", `sessions: what the chats were owed a wake for as Filament last stopped could not be read (${e?.message || e}); their next turns carry what came`);
      }
    if (memory.archive)
      try {
        const unread = tellUnreadNotes(keptAtStart);
        if (unread) log("info", `sessions: ${unread} message${unread === 1 ? "" : "s"} the cut turns never read, told to their chats with their next turn`);
      } catch (/** @type {any} */ e) {
        log("warn", `sessions: the messages the cut turns never read could not be kept for their chats (${e?.message || e})`);
      }
    if (memory.archive)
      try {
        const ended = tellStoppedCommands(memory.archive);
        if (ended) log("info", `background commands: ${ended} running as Filament last stopped, told to their chats with their next turn`);
      } catch (/** @type {any} */ e) {
        log("warn", `background commands: what ran as Filament last stopped could not be read (${e?.message || e}); no chat is told of it`);
      }
    try {
      const cut = flows.reconcile();
      if (cut) log("info", `flows: ${cut} flow${cut === 1 ? "" : "s"} the last stop cut wait${cut === 1 ? "s" : ""} for the person's Go on`);
    } catch (/** @type {any} */ e) {
      log("warn", `flows: what the last stop cut could not be settled (${e.message})`);
    }
    if (memory.archive) mcpEvents.recover(flowStore.get);
    // Settle interrupted worktree operations before threads or turns can start using the folders again.
    if (memory.archive && !draining)
      try {
        for (const id of memory.archive.interruptedWorktreeSets()) {
          if (draining || memoryClosing) return false;
          try {
            await worktreeSets().recover(id);
          } catch (/** @type {any} */ e) {
            log("warn", "worktree set " + id + " needs attention: " + e.message);
          }
        }
      } catch (/** @type {any} */ e) {
        log("warn", "worktree sets could not be read: " + e.message);
      }
    if (memoryClosing) return false;
    // A thread's start a stop left unsettled (app/threads.js): one that never got its brief is taken back, and one
    // that owes its starter its first reply owes it again.
    if (memory.archive)
      try {
        const left = threads?.reconcile() ?? { back: 0, owes: 0 };
        if (left.back || left.owes) log("info", `threads: ${left.back} that never got a brief taken back, ${left.owes} owing a first reply`);
      } catch (/** @type {any} */ e) {
        log("warn", `threads: the starts the last stop left unsettled could not be read (${e?.message || e})`);
      }
    // Each thread on another machine that stands is followed again from where its letters were read (app/remote-threads.js).
    if (memory.archive)
      try {
        const kept = remoteThreads?.resume() ?? { followed: 0, back: 0 };
        if (kept.followed || kept.back) log("info", `threads: ${kept.followed} on other machines followed again, ${kept.back} whose start a stop cut taken back`);
      } catch (/** @type {any} */ e) {
        log("warn", `threads: the threads on other machines could not be read to follow them again (${e?.message || e})`);
      }
    // A sync that waited for a chat's turn when Filament stopped went nowhere: its lanes say so.
    try {
      const dropped = spaceStore.dropWaiting("Filament started again before the chat's turn ended, so it was not sent: run the sync again");
      if (dropped) log("info", `space: ${dropped} lane${dropped === 1 ? "" : "s"} of a sync waited when Filament stopped; ${dropped === 1 ? "it says" : "they say"} so`);
    } catch (/** @type {any} */ e) {
      log("warn", `space: the syncs left waiting could not be read (${e.message})`);
    }
    // A graph task a stop cut fails, and its session hears it with its next turn (HarnessV3-TaskGraph G2-9).
    try {
      const told = graphs.reconcile();
      if (told) log("info", `task graphs: ${told} session${told === 1 ? "" : "s"} will hear what the last stop cut`);
    } catch (/** @type {any} */ e) {
      log("warn", `task graphs: what the last stop cut could not be settled (${e.message})`);
    }
    return wentOver;
  };
  // ----------------------------------------------------------------------------------------------
  // Admin API: one route table over the five areas (http/admin/*), behind the loopback/token and CSRF guards.
  // ----------------------------------------------------------------------------------------------

  // Settings › MCP servers (HarnessV4_Settings_Plan HS-1): each place's list, written one server at a time. Import from
  // other apps reads Claude Desktop's file under APPDATA and Codex's under CODEX_HOME where they are set. A Space's
  // dashboards reach a project's servers through it too (HarnessV4_Space_Plan S4a).
  mcpServers = createMcpServers({ sessions, memory, config, pack, tests: mcpTests, reach: mcpReach,
    tested: (chat, spec) => {
      agentLoop.connectorTested(spec);
      connectors.tested(chat ? `chain:${chat}` : null, spec);
    },
    appData: process.env.APPDATA || "", codexHome: process.env.CODEX_HOME || "", signIns: mcpSignIns, log,
    ownName: (id) => { try { return spaceStore.get(id).own?.name || null; } catch { return null; } },
    // A place's list shows the servers its plugins on bring (the Designer's of 10-26), marked with their plugin.
    pluginDefaults: plugins.serverDefaults,
    pluginServers: (p) => plugins.serversAt(pluginPlaces.onAt(p.scope), { project: p.projectId, chat: p.chainId, cwd: p.cwd, model: p.model }).map((s) => ({ ...s, onPlace: pluginPlaces.placeOn(s.plugin, p.scope) })),
    // A plugin that brings connectors alone stands for them under Connectors: off at a place, its row stays there, off.
    pluginsOff: (p) => plugins.serversOff(pluginPlaces.onAt(p.scope), { project: p.projectId, chat: p.chainId, cwd: p.cwd, model: p.model }).map((s) => ({ ...s, offHere: pluginPlaces.at(s.plugin, p.scope).here })) });
  threadViews = createThreadViews({ memory, devices, machines, self: () => machine.get().id, quiet: wordsOwn, sessions, runs, liveWords });
  const madeList = createMadeList({ archive: () => memory.archive, artifacts: artifactStore, runs, told: (chainId) => events.publish("settings", { type: "made", chainId }) });
  // Each chat a turn of Filament's own waits to be tried again in, and until when (wake.js `waiting`): the holders
  // read's, for the page; a stop of the chat's turn lets go of it (`afterStop`).
  const wakesAgain = { now: () => [...wakesWaiting()].map(([chainId, at]) => ({ chainId, wakeAgain: { at } })) };
  // The feed of this machine's chats (services/chat-feed.js), for a page that lists them away from it: made of what the
  // page's own reads are, by the rules its left bar draws them by. Nothing is read before the first asks.
  const folderKeys = remoteKeys();
  const placeMarks = createPlaceMarks({ events, keptMs: CHANGES_TTL_MS });
  const machineLoad = machineLoadOf({ dataDir, memory });
  const feedReads = createFeedReads({
    memory, runs, sessions, subagents, rules: FEED_RULES,
    listed: createChatsListed({ memory, devices, chatOwners, remoteThreads, threadTool: thread, everything, remoteKeys: folderKeys }),
    atWork: createAtWork({ memory, sessions, sessionTurns, flows, dashboards, wakesAgain }),
    ...createAsksWaiting({ memory, usage, sessionTurns, runs, subagents, sessions, graphs }),
    place: async (folder, apart, fresh) => {
      const f = await allowedFolderSoon(config.get(), folder);
      return f.ok ? { ...(await placeMarks.markAt(apart ? "apart" : "light", f.root, folder, fresh)), cwd: folder } : null;
    },
    load: () => machineLoad.read(),
  });
  const chatFeed = createChatFeed({ events, ...feedReads, every: FEED_EVERY, log });
  const phoneNotes = createPhoneNotes({
    feed: chatFeed, push, notes: notesOf, machine: () => machine.get(), seenNow: (chain) => sessionWriters.seenNow(chain),
    views: (id) => devices.list().find((d) => d.id === id)?.scope !== "full", log,
  });
  // A chat whose work ends with no window of the person's showing it takes its unread mark here, whatever is open.
  const finishedMarks = createFinishedMarks({
    events, log, leaving: () => draining,
    chat: (chain) => {
      const a = memory.archive;
      const m = a?.metaOf(chain, ["archived", "unread", "unreadStays"]);
      if (!a || !m || m.archived || chatOwners.awayOf(chain)) return null;
      const lead = a.threadStarters([chain]).get(chain);
      const away = lead ? a.archivedStarters([chain]).get(chain) : null;
      return { unread: !!m.unread, stays: !!m.unreadStays, thread: !!lead, led: !!lead && (away ? !!away.under : !!a.chainHead(lead)) };
    },
    busy: (chain) => !!sessionTurns.holder(String(memory.archive?.chainHead(chain)?.key)) || sessions.asking(chain),
    seenNow: (chain) => sessionWriters.seenNow(chain),
    mark: (chain, display) => void memory.patchSessionSettings(chain, { patch: { display } }, { via: "finished" }),
    quiet: () => (memory.archive ? memory.sessions("", { kinds: ["interactive", "fork"], archived: "exclude", internal: "exclude", limit: 500 }) : []).filter((/** @type {any} */ s) => s.threadOf && s.unread && !s.unreadStays && endedWell(memory.archive?.getTurns(String(s.id), { last: 1 })[0])).map((/** @type {any} */ s) => String(s.id)),
  });
  sessionWriters.onSeen = (chain, ms) => finishedMarks.cameToSight(chain, ms);
  sessionWriters.onAway = (chain, ms) => finishedMarks.leftAlone(chain, ms);
  sessionWriters.onLost = (chain, ms) => finishedMarks.wentQuiet(chain, ms);
  const handleAdmin = createAdminHandler({
    chatFeed,
    remoteKeys: folderKeys,
    placeMarks,
    machineLoad,
    agentWindows: createAgentWindows({ archive: () => memory.archive, upstream: (id) => findUpstream(config.get(), id), former: (up) => ranBeforeOf(dataDir, codexWentOn, up).homes, records: (id) => usage.forChain(id).records }),
    madeList,
    config,
    log,
    usage,
    ops,
    memory,
    health,
    bridge,
    agentBridges,
    accounts,
    payments,
    logins,
    codingAgents,
    agentUpdates,
    mcp,
    mcpServers,
    mcpEvents,
    threadViews,
    mcpSignIns,
    providers,
    alerts,
    events,
    runs,
    changesKept,
    liveWords,
    terminal,
    browsers,
    browserHost,
    sseClients,
    liveAborts,
    qoderLogins,
    overrides,
    VERSION,
    startedAt,
    dataDir,
    supervisor,
    machine,
    devices,
    ownAgents: ownDevice,
    // Who serves each model, told to another of the person's own machines, and to one that acts here as they do.
    tellsProviders: (device) => tellsProviders(device?.id),
    modelChoices: async () => choiceBook(await modelBook.fresh()),
    gitLogins,
    shared,
    memorySync,
    sameSync,
    group,
    groupEntry,
    groupKeeper,
    link,
    push,
    personHere,
    owner,
    remoteCopies,
    transfers,
    moves,
    chatHandover: () => chatHandover,
    moveOffers: () => moveOffers,
    // The programs run for a chat here, its commands and the coding agents' (services/chat-load.js).
    programs: () => [...commandsAtWork(), ...agentBridges.flatMap((/** @type {any} */ b) => b.programs())],
    // Whether any works on this machine now, its commands left running among it (services/machine-overload.js).
    chatsWork: () => chatsAtWork().size > 0 || commandsAtWork().some((c) => c.chat),
    chatCalling: () => chatCalling,
    bringBack: () => bringBack,
    movePlaces,
    remoteWork,
    selfUpdate,
    updatePort: supervisor === "desktop" ? /** @type {any} */ (process).parentPort : null,
    cfgForModels,
    discover,
    catalogue: catalogueNow,
    persistModelCache,
    discoveryOf,
    ownNames,
    sameAs,
    typedAs,
    newModels,
    heldModels,
    keyedFor,
    labelsFor,
    dryRun: (input) => dryRunWith(config.get, wireApiFor, input),
    sessions,
    copies,
    worktreeSets,
    agentCards,
    pack: pack ? { name: pack.name, agent: pack.agent, lock: pack.lock, ...(pack.composer ? { composer: pack.composer } : {}) } : null,
    artifacts: artifactStore,
    artifactFeeds,
    spaces: spaceStore,
    spaceFiles,
    spaceSync,
    dashboards,
    appSecrets,
    commandSecrets,
    spaceDrafts,
    spacePulls,
    routines,
    guidance,
    scriptWatch: scripting,
    webhookWatch: posting,
    spaceAsks,
    secondLook,
    results: handOn,
    letters,
    threadArchive,
    chatOwners,
    // A chat's threads as `filament threads` reads and starts them (http/admin/sessions.js): the thread tool's own way
    // in, and what each follower knows of a thread on another machine.
    threadTool: thread,
    remoteThreads,
    // What follows a deliberate stop of a chat's turn, at each door: the page's Stop, its Stop of a run, Traffic's cancel row.
    afterStop: afterChatStop,
    stillOpen,
    // A worktree removed or put back, Filament's copies cleaned up (http/admin/git.js): what each chat's Still open says
    // of its folder is read anew at the next look, not minutes on (the reviewer's of 11-10).
    openMoved: () => {
      holdsRead.clear();
      stillOpen.moved();
    },
    flows,
    savedFlows,
    spaceNames: space.nameOf,
    spaceApart: space.apart,
    // What an `@#` in the message box lists: the project's names, by the language servers the loop keeps warm.
    projectSymbols: (query, o) => agentLoop.symbols(query, o),
    ownSpaces,
    everything,
    pluginSources,
    plugins,
    pluginPlaces,
    skillStore,
    skillPlaces,
    skillLibrary,
    crafterChats,
    // Filament's community links for the left bar's card, read from the public repository (services/community.js); a
    // test hands in a stand-in for GitHub (`communityFetch`).
    community: createCommunity({ fetch: overrides.communityFetch || globalThis.fetch }),
    connectorCatalogue,
    subagentModelProblem,
    memoryTargetOf,
    workerProblem,
    subagentModelFacts,
    subagents,
    graphs,
    taskNotes,
    // A coding agent's own agents, read from the session's turns' runs for the session's list (E15 step 5).
    guests: createGuests({ runs, turnRuns: (chainId, limit) => sessions.turnRuns(chainId, limit) }),
    sessionTurns,
    // Every session's coding-agent tasks now (`bridge.onTasks` above): an idle-only stop waits for the agents among them.
    agentTasksNow: () => [...agentTasks.values()].flat(),
    wakesAgain,
    // The sessions whose coding agent's own agents work now: a worktree they work in is not removed (GW-D39).
    agentWork: () => [...agentTasks].filter(([, tasks]) => tasks.some((t) => AGENT_WORK.has(t.kind))).map(([chain]) => chain),
    footprint,
    sessionWriters,
    visits,
    embed: () => embedNow.settings,
    /** How the door stands, as `filament embed` says it; null while it is off. */
    embedState: () => {
      const { settings } = embedNow;
      const { listening: at, error } = embed.state();
      return settings.enabled ? { listening: at, error, name: settings.name, sites: settings.sites, feed: settings.feed?.url ?? null, full: settings.full } : null;
    },
    destinationFor,
    environment: deps.environment,
    stopApi: () => api.stop(),
    // The stop's first step, taken the moment one is asked for: no model request and no session turn starts after it.
    // What runs by itself stops first (r-itself, 11-12): a turn sent through a door about to close is refused, and
    // what a watcher hears from here on waits in its Space for the next start.
    drain: () => {
      routines?.stop();
      draining = true;
    },
    isDraining: () => draining,
    listening: () => listening,
    // The network's listener (services/lan-tls.js), made below with the servers: asked only once a request comes.
    lan: () => lan,
    // The artifacts' network address (http/artifacts.js `artifactsListener`), where /state says a page reads them.
    artifactsNet: () => artLan,
    // The passes of this machine's artifacts' addresses (http/artifacts.js `localArtifactsDoor`), which /state gives.
    artifactPasses: () => artifactPasses,
    // Why Filament's port at the other loopback address is another program's (`holdTwin`), which keeps a browser here
    // from pairing: "" where it is Filament's.
    loopbackTaken: () => twinTaken,
    // Settled once that is known (`twinSettled`): a code for a browser here is decided after it.
    loopbackSettled: () => twinSettled,
    // Filament on the tailnet (services/tailscale.js `createTailnetShare`), made below with the servers.
    tailnet: () => tailnet,
    // Anonymous telemetry (services/telemetry.js), made below with the alerts' timer.
    telemetry: () => telemetry,
    // Windows Firewall as admin/remote.js reads and changes it: tests answer for it.
    ...(overrides.firewall ? { firewall: overrides.firewall } : {}),
    selfPort,
    selfBase,
    onShutdown,
    onStop: (/** @type {() => Promise<unknown>} */ fn, commands = () => /** @type {number[]} */ ([])) => void atStop.set(fn, commands),
    // What works and what waits (app/work-now.js), made below with the website's door.
    workNow: () => workNow.look(),
    commandsNow: () => othersCommands().length + runningShellCount(),
    // Whether this machine is held awake (services/awake.js), made below with what works.
    awake: () => awake.said(),
  });

  // A copy idle a week goes once memory has opened, so the chats in it go with it (http/admin/sessions.js hears it),
  // then every hour; a folder a removal left is removed again with it.
  /** @type {ReturnType<typeof setInterval> | null} */
  let copiesSweep = null;

  // Watched conditions, checked quietly in the background: a degraded memory engine and today's spend.
  const alertTimer = setInterval(() => {
    try {
      if (config.get().alerts?.degraded !== false && memory.engineLive().state === "degraded")
        pushAlert(
          "memory",
          "the memory engine is degraded: recall runs on the archive alone until it restarts (Restart on Settings › Memory)",
          `memory-degraded:${Math.floor(Date.now() / 3600_000)}`,
        );
      const cap = Number(config.get().alerts?.dailyCostUsd) || 0;
      if (cap > 0) {
        const today = usage.dailyStore.list({ limit: 1 })[0];
        if (today && (today.cost || 0) >= cap)
          pushAlert(
            "budget",
            `today's client spend is $${(today.cost || 0).toFixed(2)}, past the $${cap} alert`,
            `budget:${today.day}`,
          );
      }
    } catch {}
  }, 30_000);
  alertTimer.unref?.();

  // Anonymous telemetry (services/telemetry.js): armed by bin/filament.js alone, so a test's Filament never sends. On by
  // default in an official build alone (its build-info.json says so) or where FILAMENT_TELEMETRY=1 asks for it; off by
  // default in a checkout and any other build, where the person's own switch turns it on.
  const installKind = installKindOf(supervisor, {
    serverBuild: (() => {
      try {
        return JSON.parse(readFileSync(join(__dirname, "..", "build-info.json"), "utf8"))?.kind === "server";
      } catch {
        return false;
      }
    })(),
    checkout: isCheckout(),
  });
  // An install's no, said before this first start (the Windows installer's, or the JetBrains plugin's until the person
  // answers it): the setting, where the person has chosen nothing yet.
  if (takeInstallChoice(dataDir) && typeof config.get()?.telemetry?.enabled !== "boolean") changeFields(config, { set: { "telemetry.enabled": false } });
  const telemetry = createTelemetry({
    dataDir,
    armed: !!sendsTelemetry,
    onByDefault: officialBuild(join(__dirname, "..")) || process.env.FILAMENT_TELEMETRY === "1",
    config,
    usage,
    events,
    log,
    context: () => {
      const intl = Intl.DateTimeFormat().resolvedOptions();
      return { version: VERSION, platform: process.platform, arch: process.arch, install: installKind, locale: intl.locale, timeZone: intl.timeZone };
    },
    features: () => {
      const cfg = config.get();
      const n = (/** @type {() => number} */ f) => {
        try {
          return f();
        } catch {
          return 0;
        }
      };
      return {
        memory: cfg.memory?.enabled !== false,
        lan: cfg.server?.lan?.enabled === true,
        tailscale: cfg.server?.tailscale?.serve === true,
        artifacts: n(() => artifactStore.list().length),
        spaces: n(() => spaceStore.projects().length),
        machines: n(() => machines.list().length),
        devices: n(() => devices.list().filter((d) => !d.revokedAt).length),
      };
    },
  });

  const responsesDoor = createResponsesFrontDoor({ config, pipeline });
  // The most a request may take to arrive whole, its headers and its body: Node's own default, five minutes. A request
  // still arriving past it has its socket closed — a 408 on it where nothing was written there yet — so a client that
  // sends a byte a minute holds no socket and no handler. It times the request alone: an answer that streams for
  // longer — a model's reply, an event stream, a WebSocket once upgraded — is never cut by it. Node looks at its clocks
  // every 30 s, or as often as a shorter deadline needs.
  const requestMs = Math.max(1000, Number(overrides.requestMs) || 300_000);
  // The artifacts' pages, at their own addresses: this machine's `<name>.art.localhost`, and the network's (below).
  const artifactsAnswer = createArtifactsHandler({ store: artifactStore, server: () => config.get().server, port: selfPort, feeds: artifactFeeds, dashboards, sql: appSql, pageHost: () => machine.pageHost() });
  // This machine's, where its programs need the owner key, by the pass their addresses carry (x41): /api/state gives
  // Filament's page its pass for every artifact.
  const artifactsHere = localArtifactsDoor({ answer: artifactsAnswer, server: () => config.get().server, devices, passes: artifactPasses });
  // A coding agent's hooks, under its session's MCP door: its running turn answers them (the hook door, k1). A test
  // may give a held answer (a pre-tool hook that waits for the person, k2) less time (`overrides.agentHookHeldMs`).
  // A call's result is answered with the text its chat hides taken out, read as its MCP tools' answers read it (k15).
  // Codex's hooks call a tool of the same MCP server instead, which the door answers the same (codex/hooks.js).
  const agentHooks = createAgentHookDoor({ contextFor: (token) => mcp.contextFor(token), server: () => config.get().server, redactOf: (chainId) => deps.sessions?.redactorFor(chainId) ?? null, log,...(overrides.agentHookHeldMs ? { heldMs: () => Math.max(50, Number(overrides.agentHookHeldMs)) } : {}) });
  mcp.hooks = agentHooks.answer;
  // Grok Build's hook before its calls, at its conversation's own address (acp/grok-ask.js): answered as the hook door
  // answers, by the conversation's turn, and where Filament has nothing to say by Grok's own ask, the chat's switch.
  const grokAsks = createAgentHookDoor({ contextFor: (token) => bridge.contextForGrokAsk(token), server: () => config.get().server, log, fallback: { answer: GROK_ASK_ANSWER, said: "with its ask, which the chat's switch judges" }, ...(overrides.agentHookHeldMs ? { heldMs: () => Math.max(50, Number(overrides.agentHookHeldMs)) } : {}) });
  const frontDoor = createFrontDoor({
      config,
      log,
      deps,
      pipeline,
      responsesDoor,
      mcp,
      memoryMcp,
      mcpEvents,
      connectors,
      admin: handleAdmin,
      artifacts: artifactsHere,
      hooks: createHookDoor({ dashboards, server: () => config.get().server, log }),
      watchHooks: createWatchHookDoor({ watch: posting, server: () => config.get().server, log }),
      agentHooks,
      grokAsks,
      opening: () => (opened ? null : openedAtStart),
      isDraining: () => draining,
      VERSION,
      startedAt,
      machine,
      devices,
    });
  // A model call sending a device's token — another machine's agents through an SSH tunnel — passes the network's door
  // here too (front-door.js `mainDoor`).
  const door = mainDoor(frontDoor, { devices });
  const server = http.createServer({ connectionsCheckingInterval: Math.min(30_000, requestMs) }, door);
  // Filament's port at the other loopback address, [::1] where it listens on 127.0.0.1 (x40, the hunt on x38): a browser
  // may reach this Filament's own name (`filament-….localhost`) over IPv6 first, where another program holding it would
  // answer the name, read a pairing page's code and get this computer's browser's cookie. The same doors.
  const twin = http.createServer({ connectionsCheckingInterval: Math.min(30_000, requestMs) }, door);
  /** Why the other loopback address at Filament's port is not Filament's, in words: "" where it is, or the system has none. */
  let twinTaken = "";
  /** Settled once the other loopback address is held or found taken (`holdTwin`): a code for a browser here waits for it. */
  let twinSettled = Promise.resolve();
  // Three WebSockets: a desktop app's browser host (HarnessV4_Browser_Plan BR-D2; a viewer's app, b-remote), a page's
  // run follows (one socket a page, so its followed runs hold none of the browser's six connections to this host — and
  // the chats' browsers cast live to a page with no app of its own to show them, another machine's), and the terminal's
  // stream — which answers every other upgrade, refusing what is none of them. A viewer's app's link carries its pages'
  // streams to this machine's loopback (b-tunnel), never to a port Filament listens on.
  const hostUpgrade = browserUpgrade({ config, browserHost, devices, tunnels: tunnelsFor({ places: ownPlaces, name: () => machine.get().name }) });
  const runsUpgrade = runSocketUpgrade({ config, runs, liveWords, sseClients, devices, browsers, chatFeed, sessionWriters, here: () => machine.get()?.name || "", archive: () => memory.archive });
  const termUpgrade = terminalUpgrade({ config, terminal, devices });
  // An upgrade whose target no address reads is refused on the raw socket before any of them parses it: a throw there
  // would leave the socket open and unanswered.
  /** @param {import("node:http").IncomingMessage} req @param {import("node:stream").Duplex} socket @param {Buffer} head */
  const upgrade = (req, socket, head) => {
    if (!URL.canParse(String(req.url || ""), "http://localhost")) {
      socket.write("HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\nthe request's target is no address");
      return void socket.destroy();
    }
    void (hostUpgrade(req, socket, head) || runsUpgrade(req, socket, head, door) || termUpgrade(req, socket, head));
  };
  for (const s of [server, twin]) {
    s.on("upgrade", upgrade);
    s.requestTimeout = requestMs;
    s.headersTimeout = Math.min(120000, requestMs);
    s.keepAliveTimeout = 65000;
  }
  /**
   * Filament's port held at the other loopback address too (`twin`): [::1] beside 127.0.0.1 (or a wildcard of IPv4's),
   * 127.0.0.1 beside [::1]. Another program's there is said (`twinTaken`) and kept from no start; a system with no such
   * address has no browser reach it either. @param {string} bound  the address the main listener holds @param {number} port
   * @returns {Promise<void>}
   */
  const holdTwin = (bound, port) =>
    new Promise((resolve) => {
      const other = bound === "127.0.0.1" || bound === "0.0.0.0" ? "::1" : bound === "::1" ? "127.0.0.1" : "";
      if (!other) return resolve();
      const held = () => {
        twin.off("error", failed);
        // Held, it may still fail later on a socket of its own: said in the log, never thrown (x51, the hunt on x40).
        twin.on("error", (/** @type {any} */ e) => log("warn", `Filament's listener at ${hostAndPort(other, port)}: ${e?.message || e}`));
        resolve();
      };
      const failed = (/** @type {any} */ e) => {
        twin.off("listening", held);
        if (e?.code === "EADDRINUSE" || e?.code === "EACCES") {
          twinTaken = `${hostAndPort(other, port)} is another program's, where a browser on this computer may reach Filament's own name: no browser here is paired until that program lets go of it, or Filament listens at another port (server.port).`;
          log("warn", twinTaken);
          // A browser here paired before that program took the address may send it its cookie at Filament's name: each
          // is let go, so what it may have handed that program opens nothing here (x51, the hunt on x40).
          const gone = devices.browsersHere();
          for (const id of gone) devices.revoke(id);
          if (gone.length) log("warn", `Filament let go of ${gone.length === 1 ? "the browser" : `${gone.length} browsers`} paired on this computer: ${gone.length === 1 ? "its cookie" : "their cookie"} may reach that program. Pair again once it lets go of the address.`);
        }
        resolve();
      };
      twin.once("listening", held);
      twin.once("error", failed);
      twin.listen(port, other);
    });
  // On my network (the owner's remote Filament of 11-06, Part 2): an https listener of its own,
  // behind the network's door (front-door.js `lanDoor`), with the run socket, the terminal's stream and the browser host
  // — there a viewer's app's alone, by its full device's sign-in (b-remote). On and off as server.lan says, once
  // Filament listens.
  const networkDoor = lanDoor(frontDoor, { devices });
  const lan = createLanListener({
    dataDir,
    handler: networkDoor,
    upgrade: (req, socket, head) => {
      if (!URL.canParse(String(req.url || ""), "http://localhost")) return void socket.destroy();
      void (hostUpgrade(req, socket, head) || runsUpgrade(req, socket, head, networkDoor) || termUpgrade(req, socket, head));
    },
    name: () => machine.get().name,
    log,
    ...(overrides.lanHost ? { host: overrides.lanHost } : {}),
  });
  // The artifacts on the network (the owner's remote Filament of 11-06, Part 4): one https address of their own at the
  // listener's port + 1, its certificate, for this machine and the devices paired alone — on and off with it.
  const artLan = artifactsListener({
    dataDir,
    answer: artifactsAnswer,
    server: () => config.get().server,
    devices,
    name: () => machine.get().name,
    log,
    ...(overrides.lanHost ? { host: overrides.lanHost } : {}),
  });
  // Over Tailscale (the owner's remote Filament of 11-06, Part 2): tailscale serve hands Filament's pages, behind
  // the network's door, and the artifacts' network address to doors of their own on loopback — on and off as
  // server.tailscale says, once Filament listens; its sockets as the network's. Tests answer for Tailscale's command line.
  const tailnet = createTailnetShare({
    handler: networkDoor,
    upgrade: (req, socket, head) => {
      if (!URL.canParse(String(req.url || ""), "http://localhost")) return void socket.destroy();
      void (hostUpgrade(req, socket, head) || runsUpgrade(req, socket, head, networkDoor) || termUpgrade(req, socket, head));
    },
    artifacts: artifactsDoor({ answer: artifactsAnswer, server: () => config.get().server, devices, log, passes: createPasses({ key: passKeyIn(dataDir) }) }),
    log,
    memo: fileMemo(join(dataDir, "tailnet-serve.json")),
    ...(overrides.tailnet ?? {}),
  });
  // The door a website's visitors come in by (http/embed-door.js): on and off as server.embed says, once Filament listens.
  /** @param {string} path @param {unknown} body */
  const embedCall = (path, body) => loopbackPost(`${selfBase()}/api/${path}`, { headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const embedReady = () => opened && !draining && !!memory.archive;
  const siteMessages = createSiteMessages({ archive: () => memory.archive, sessions: () => deps.sessions, runs, events, call: embedCall, plain: plainContent, ready: embedReady, log });
  const outsideFeed = createOutsideFeed({ dataDir, name: () => embedNow.settings.name, archive: () => memory.archive, transcript: (chat, o) => /** @type {any} */ (deps.sessions).transcript(chat, o), agent: (chat, id) => (subagents.recall(chat), subagents.get(id)), runs, events, ready: embedReady, redactor: (chat) => /** @type {any} */ (deps.sessions).redactorFor(chat), log, ...overrides.outsideFeed });
  /** What waits to be told to the website, while its address may still take it: it holds a stop of an idle Filament. */
  const feedWork = () => {
    const w = outsideFeed.waits();
    return w && Date.now() - w.since < FEED_HOLDS_MS ? [{ chat: null, since: w.since }] : [];
  };
  const workNow = createWorkNow({
    memory,
    usage,
    runs,
    sessionTurns,
    sessions,
    subagents,
    agentTasks,
    commands: allCommands,
    // Another machine's agents' commands, one of no chat's, and the person's terminals.
    others: () => othersCommands().length + runningShellCount() - allCommands().reduce((n, c) => n + c.commands.length, 0) + terminal.own().length,
    flows,
    graphs,
    apps: dashboards,
    routines: () => routines,
    starts: () => [...(goingOn ? [{ chat: null, since: null }] : []), ...sessions.sendsNow(), ...[...waker.going(), ...goalWaker.going(), ...(handOn?.going() || [])].map((chat) => ({ chat, since: null }))],
    jobs: () => [
      ...copies.all(),
      ...[...memory.jobs.values()].filter((j) => j.status === "running").map((j) => ({ chat: null, since: Date.parse(j.startedAt) })),
      ...Array.from({ length: codingAgents.installsNow() + (agentUpdates?.now() || 0) }, () => ({ chat: null, since: null })),
      ...[safeCopies?.copying()].flatMap((since) => (since ? [{ chat: null, since }] : [])),
      ...moves.copiers.working().map((since) => ({ chat: null, since })),
      ...feedWork(),
    ],
    signIns: () => logins.signingIn(),
    comeBacks: comeBacksNow,
    wakesAgain: wakesWaiting,
    events,
  });
  // This machine held awake while they work: a command of no chat's is another machine's agent's, or the person's own
  // terminal, which holds nothing.
  const awake = createAwake({
    mode: () => config.get().server.awake,
    work: () => {
      const { holds, next } = workNow.look();
      return { next, holds: [...holds.filter((h) => h.kind !== "command" || h.chat), ...othersCommands().map((since) => ({ kind: /** @type {const} */ ("command"), chat: null, since }))] };
    },
    system: overrides.keepAwake ?? createKeepAwake({ helper: helperFor }),
    log,
  });
  // A chat that goes on on another machine: from here (`chatHandover`), and to here (`handoverThere`), whose steps the
  // machine it comes from asks for under its ticket.
  const systemName = () => systemOf().name;
  const bringBack = createBringBack({
    dataDir,
    copiers: moves.copiers,
    records: createMoveRecords({ dataDir, role: "back", log }),
    owners: chatOwners,
    git: { fileAt, mergeFile },
    ticketAt: movePlaces.ticketAt,
    key: () => loadKey(dataDir),
    returning: (of) => returns.returning(of),
    told: ({ chat, ...bring }) => events.publish("turns", { type: "chat-bring", chainId: chat, bring }),
    log,
  });
  const arrivals = createArrivals({
    copiers: moves.copiers,
    projects: () => projectFolders(),
    may: mayWorkIn,
    listed: () => (config.get().agentLoop?.roots || []).map(String),
    closed: () => [dataDir, remoteCopies.root],
    trees: { treeDropped, workDropped },
    cloneWith,
  });
  const atWork = atWorkIn({ work: () => workNow.look(), archive: () => /** @type {import("./services/memory/archive.js").Archive} */ (memory.archive) });
  const clones = createClones({
    dataDir,
    copiers: moves.copiers,
    arrivals,
    atWork,
    git: { cloneAt, inTheWay, branchThere, tipOf, takeWork, treeMade, treePlaced, putInPlace, takenBack, gitOf, branchFor },
  });
  const returns = createReturns({ dataDir, copiers: moves.copiers, arrivals, owners: chatOwners, brings: bringBack, git: { gitOf, tipsOf, busyIn, takeGit, dropGit, joinGit, linesThere, runMarks, branchFor, standsAs }, atWork, machine: () => machine.get() });
  const handoverThere = createHandoverThere({
    dataDir,
    copiers: moves.copiers,
    tickets: moves.tickets,
    records: createMoveRecords({ dataDir, role: "there", log }),
    arrivals,
    returns,
    clones,
    packages: chatPackages,
    owners: chatOwners,
    archive: () => /** @type {import("./services/memory/archive.js").Archive} */ (memory.archive),
    git: { gitThere, putRight, stateOf, branchOff, hasOf, gitOf },
    machine: () => machine.get(),
    version: VERSION,
    system: systemName,
    resolves: (name) => !!placeOfName(config.get(), parseAgentModel(name)?.model || name)?.up,
    opened: (chats) => memory.onListMoved?.(chats),
    log,
    ...overrides.handoverThere,
  });
  Object.assign(moveSteps.landing, handoverThere.steps);
  Object.assign(moveSteps.source, bringSteps({ dataDir, copiers: moves.copiers, machine: () => machine.get(), system: systemName, commitsSince, ended: moves.tickets.end }));
  /** @type {ReturnType<typeof createMoveRecords<import("./app/chat-handover.js").Going>>} */
  const goings = createMoveRecords({ dataDir, role: "here", log });
  const chatHandover = createChatHandover({
    dataDir,
    copiers: moves.copiers,
    records: goings,
    packages: chatPackages,
    owners: chatOwners,
    archive: () => /** @type {import("./services/memory/archive.js").Archive} */ (memory.archive),
    git: { goingWith, stateOf, changedIn, differs, branchFor, commitsSince, gitOf, packGit, isIn, repoKeyOf, byGit, commitsNamed, lfsNamed, packWork, standsAs },
    sessions,
    settle: (chainId) => bridge.chatGoing(chainId),
    sessionTurns,
    work: () => workNow.look(),
    learning: (chainId) => memory.learner?.running.has(chainId) === true,
    unapplied: (chainId) => subagents.list(chainId, { head: true }).reduce((n, s) => n + (Number(s.work?.pending) || 0), 0),
    flowsOf: (chainId) => flowStore?.list(chainId) ?? [],
    modelAway: (name) => modelAway(config.get(), name),
    line: moves.lines.end,
    ticketAt: movePlaces.ticketAt,
    machine: () => machine.get(),
    system: systemName,
    key: () => loadKey(dataDir),
    notYet: () => (opened && !memory.archive ? `No chat can move: ${memory.archiveWhy()}` : "Filament is starting: ask again in a moment"),
    told: (move) => {
      events.publish("turns", { type: "chat-move", chainId: move.chat, move });
      moves.lines.tell(move.transfer, move);
    },
    taken: (chainId) => moveOffers.drop(chainId),
    ended(transfer, over) {
      moves.lines.close(transfer);
      if (over) moves.tickets.end(transfer, "line");
    },
    log,
    ...overrides.handover,
  });
  // Another machine's agents' device takes no chat of this machine's own: those that left from there alone, and those
  // that went there. Which machine that is, its pairing says: the ticket's `from` is the caller's own word.
  const mayAsk = (/** @type {import("./services/move/tickets.js").Ticket} */ { device, from }, /** @type {string} */ chat) => {
    const d = devices.get(device);
    if (d?.scope !== "agent") return true;
    const its = devices.machineOf(device);
    if (!its || its !== from.id.toLowerCase()) return false;
    return chatOwners.awayOf(chat)?.to.id.toLowerCase() === its || chatOwners.all().some((o) => o.standing === "here" && o.other.id.toLowerCase() === its && o.chats.includes(chat));
  };
  Object.assign(moveSteps.line, callSteps({ handover: () => chatHandover, lines: moves.lines, may: mayAsk }));
  const chatCalling = createChatCalling({
    dataDir,
    moves,
    away: chatOwners.awayOf,
    isHere: (chat) => !chatOwners.awayOf(chat) && !!memory.archive?.chainHead(chat),
    ticketAt: movePlaces.ticketAt,
    machine: () => machine.get(),
    key: () => loadKey(dataDir),
    told: (move) => events.publish("turns", { type: "chat-move", chainId: move.chat, move }),
    log,
    ...overrides.calling,
  });
  const moveOffers = createMoveOffers({
    own: () => machine.get(),
    // Those the app's window keeps, those this Filament does, those whose app keeps this one, and those a chat came from or went to.
    known: () => {
      /** @type {{ id: string, name: string }[]} */
      let window = [];
      try {
        window = appMachinesOf(dataDir);
      } catch (/** @type {any} */ e) {
        log("warn", `[move] the machines the app keeps could not be read (${e?.message || e})`);
      }
      const { nodes } = machineMap({ here: machine.get(), machines: [...window, ...movePlaces.places()], devices: devices.list() });
      return [...nodes, ...movePlaces.places(), ...chatOwners.all().map((o) => o.other)];
    },
    mayGo: (chainId, branch) => chatHandover.mayGo(chainId, branch),
    mark: (chainId, offer) => sessions.offerMoveInTurn(chainId, offer),
    unmark: (chainId) => sessions.dropMoveOffer(chainId),
    told: (chainId, offer) => events.publish("turns", { type: "move-offer", chainId, ...(offer ?? { to: null }) }),
  });
  const embedDoor = createEmbedDoor({
    settings: () => embedNow.settings,
    visits,
    front: frontDoor,
    upgrades: { runs: runsUpgrade, terminal: termUpgrade },
    archive: () => memory.archive,
    sessions: () => deps.sessions,
    call: embedCall,
    modelProblem: (name) => launchChecks().problem(parseAgentModel(name)?.model || name),
    messages: siteMessages,
    feed: outsideFeed,
    copyOf: (chat) => copyClean(chatCopy(/** @type {any} */ (deps.sessions).transcript(chat, { work: true }).turns, (p) => runs.keepImages([p]).images[0]?.ref || null), /** @type {any} */ (deps.sessions).redactorFor(chat)),
    picture: (ref) => {
      const type = runs.imageType(ref);
      const bytes = type ? runs.imageBytes(ref) : null;
      return type && bytes ? { type, bytes } : null;
    },
    work: workNow,
    memorySpent: () => usage.memorySpent(),
    machine: () => (lease && safeCopies ? { number: lease.number, data: { ...safeCopies.state(), ...(opened && !memory.archive ? { state: "unread" } : {}) } } : null),
    begun: () => opened && !draining,
    port: selfPort,
    ready: embedReady,
    maxBytes: () => config.get().server.maxBodyBytes,
    log,
  });
  const embed = createEmbedListener({ door: embedDoor, requestMs, log });
  const doorsWork = () => {
    void outsideFeed.apply(embedNow.settings.enabled && !embedNow.problem ? embedNow.settings.feed : null);
    if (!embedNow.settings.enabled) return workNow.stop();
    siteMessages.start();
    workNow.start();
  };
  config.onChange((c) => {
    embedNow = doorNow(c.server);
    memorySync.turned();
    sameSync.turned();
    sameSync.look("settings");
    void awake.look();
    visits.sweep();
    if (!listening) return;
    void embed.apply(embedNow);
    doorsWork();
  });
  config.onChange((c) => {
    if (!listening) return;
    // The app's browser is told where Filament is reached once its doors have moved.
    void Promise.all([lan.apply(c.server?.lan), artLan.apply(c.server?.lan), tailnet.apply(c.server?.tailscale)]).then(
      () => browserHost.placesMoved(),
      () => {},
    );
  });

  /** The marks' holds' sweep after the start's (`expireMarks`), stopped with Filament. @type {ReturnType<typeof setInterval> | null} */
  let marksSweep = null;
  /** The marks' holds past their time go, in every repository Filament knows (the registry's `expireMarks`); failures logged. */
  const expireMarks = () => subagents.expireMarks(knownFolders()).catch((/** @type {any} */ e) => log("warn", `sub-agents: the marks' holds could not be swept (${e?.message || e})`));
  /**
   * Every repository's helper copies put right as Filament starts (the owner's of 11-09): what an orphan holds kept on
   * its agent's refs, busy ones parked, half-made checkouts gone, past the cap the least recently used let go — in each
   * repository a project or a sub-agent works in. Then the marks' holds past their time go, and the forks of the chats
   * this Filament deleted that stayed are tried again (the review of 11-09). Never blocks the start; a repository that
   * fails is logged, and the rest go on.
   */
  const sweepCopiesAtStart = async () => {
    try {
      const r = await sweepTaskWorktrees(knownFolders(), { keep: () => new Set(subagents.treesInUse()) });
      for (const f of r.failed) log("warn", `git: the helper copies in ${f.folder} could not be put right as Filament started (${f.error})`);
      if (r.gone) log("info", `git: ${r.gone} helper cop${r.gone === 1 ? "y" : "ies"} let go as Filament started, in ${r.repos.length} repositor${r.repos.length === 1 ? "y" : "ies"}`);
    } catch (/** @type {any} */ e) {
      log("warn", `git: the helper copies could not be put right as Filament started (${e?.message || e})`);
    }
    await expireMarks();
    /** @type {string[]} */
    let deleted = [];
    try {
      deleted = [...(memory.archive?.goneChains?.().keys() || [])];
    } catch (/** @type {any} */ e) {
      log("warn", `forks: the deleted chats could not be read, so their forks were not tried again (${e?.message || e})`);
    }
    if (deleted.length) await dropForks(deleted);
    await archiveChildren();
  };
  /**
   * What follows the listen, in order: memory opened once the loop has turned (`openMemory`), and the requests waiting
   * at the front door let through; the turns the last stop cut off sent on; memory's engine installed where it is asked for. → what `start`
   * says of memory and the models.
   * @param {Promise<number>} answering  how many models can answer
   */
  const afterListening = async (answering) => {
    // The wakes asked for from here on wait for the sweep below (`wakeSoon`).
    owedAtStart = new Set();
    // A request already in that reads nothing of memory's (the page's files, /api/state) is answered before it opens.
    await new Promise((r) => setImmediate(r));
    let wentOver = false;
    try {
      wentOver = await (openingNow = openMemory());
      memorySync.turned();
    } finally {
      opened = true;
      openedNow(wentOver);
    }
    if (!draining) phoneNotes.moved();
    const memoryAt = performance.now();
    if (!draining) keepKnownModels();
    if (!draining && !copiesSweep) {
      remoteWork.lapse();
      void remoteCopies.sweep();
      copiesSweep = setInterval(() => void remoteCopies.sweep(), 3600_000);
      copiesSweep.unref?.();
    }
    // The chats that were on their way to another machine, or from one, go on from where the last stop left them: those
    // held here meanwhile are said free or given before anything of the start's own is woken.
    if (!draining && memory.archive) {
      chatHandover.start();
      bringBack.start();
      // What a return under way is told by, and what it kept, stays until it is over, whichever side of it this machine is.
      const needed = new Set(moves.copiers.transfers().flatMap((t) => [t, arrivals.of(t)?.back?.of, goings.read(t)?.back?.of]));
      void sweepKept(dataDir, { needed: (t) => needed.has(t), stands: chatOwners.stands, now: Date.now() });
      void handoverThere.start();
      chatCalling.start();
    }
    if (!draining) {
      // The turns the last stop cut off go on, now that a turn can be sent (HarnessV3-TaskGraph-v2 TG2-D83). The ones that
      // go on stay among the start's turns, which a stop's note holds (`noteAtStop`), until their resume is answered
      // other than by a stop's drain, or fails other than under a stop: one the drain refused, the stop cut, or not
      // answered yet, goes on at the next start. The others' marks say why they wait.
      const plan = resumePlan({ archive: memory?.archive ?? null, runs, kept: keptAtStart, on: config.get().sessions?.resumeAfterRestart !== false, notByItself: (chainId) => sessions.notByItself(chainId), flowGoesOn, ...(lease ? { mostDeaths: DEATHS_MOST } : {}) });
      /** @param {(chainId: string) => boolean} out */
      const letGo = (out) => {
        for (let i = keptAtStart.length - 1; i >= 0; i--) if (out(keptAtStart[i].chainId)) keptAtStart.splice(i, 1);
      };
      const going = new Set(plan.map((p) => p.chainId));
      finishedMarks.cutOff(keptAtStart.map((k) => k.chainId));
      for (const k of keptAtStart) if (!going.has(k.chainId)) spaceAsks?.released(k.chainId);
      letGo((chainId) => !going.has(chainId));
      // Each turn that goes on is noted until it has, before its run is ended: this machine may die in between.
      if (lease && memory.archive) {
        noteGoing();
        for (const end of endsLater.splice(0)) await end().catch((e) => log("warn", `sessions: the run of a cut turn could not be ended (${e?.message || e})`));
      }
      /** @param {string} chainId */
      const post = async (chainId) => {
        /** @type {{ status: number, body: any } | null} */
        let r = null;
        try {
          return (r = await postResume(chainId));
        } finally {
          if (!(r ? r.status === 503 && r.body?.restarting : draining)) {
            letGo((c) => c === chainId);
            noteGoing();
          }
        }
      };
      resumedAtStart = resumeCutTurns({ plan, archive: memory?.archive ?? null, post, log });
      // The moves the last stop left owed go on where they still stand (the lead's X12 B3): a chat's turn ended for a move,
      // and Filament stopped before the turn on the side moved to took the chat.
      try {
        const moves = sessions.goOnMoves();
        if (moves) log("info", `sessions: ${moves} move${moves === 1 ? "" : "s"} left owed as Filament last stopped, going on`);
      } catch (/** @type {any} */ e) {
        log("warn", `sessions: the moves left owed could not go on (${e?.message || e})`);
      }
      // The chats owed a wake are woken once the cut turns went on, a few seconds apart (the nudge map of 11-10): a chat
      // that went on holds its turn, which carries what came.
      // At most OWED_HOLD_MAX_MS: one cut turn that compacts first holds no chat's wake as long (FabeleHelper's of 11-10).
      const holdMs = Number.isFinite(Number(overrides.owedHoldMs)) ? Number(overrides.owedHoldMs) : OWED_HOLD_MAX_MS;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let held;
      owedWokenAtStart = Promise.race([resumedAtStart.catch(() => []), new Promise((r) => ((held = setTimeout(r, holdMs)), held.unref?.()))])
        .finally(() => clearTimeout(held))
        .then(() => sweepOwed());
      // The permission cards the chats' loops paused on are watched for their wait again, once the cut turns went on: one
      // whose wait went by while Filament was stopped is answered for the person now (core/card-wait.js).
      const cardsWatched = owedWokenAtStart
        .catch(() => [])
        .then(() => {
          if (draining) return;
          const watched = sessions.watchCardWaits();
          if (watched) log("info", `sessions: ${watched} permission card${watched === 1 ? "" : "s"} left waiting as Filament last stopped, watched for ${watched === 1 ? "its" : "their"} wait again`);
        })
        .catch((/** @type {any} */ e) => log("warn", `sessions: the permission cards left waiting could not be watched again (${e?.message || e})`));
      // The routines begin once the cut turns went on (S6): a run the stop cut and Filament resumed reads as still at
      // work, not failed; the times missed while Filament was off are caught up.
      // A Space whose project is gone was paused as memory opened, before its watches were armed (A5).
      // Not once a stop was asked for meanwhile: its first step stopped them, and nothing begins them again.
      const routinesBegun = resumedAtStart
        .catch(() => [])
        .then(() => (draining ? undefined : routines?.start()))
        .catch((/** @type {any} */ e) => log("warn", `routines: could not start (${e?.message || e})`))
        // A watcher's guidance that waited through the restart goes on, once the cut turns did.
        .then(() => guidance?.start())
        .catch((/** @type {any} */ e) => log("warn", `guidance: could not start (${e?.message || e})`));
      void Promise.all([cardsWatched, routinesBegun]).then(() => (goingOn = false));
      spaceMachines.start();
      // Where this machine answers is known once its network's listener settled.
      void Promise.resolve(lan.settled?.()).then(() => groupKeeper.start());
      // Only the process that owns the port installs memory's engine: one that could not listen never does.
      if (autoInstall) memory.armAutoInstall();
      // The copies a crash or the last stop left are put right now, in the background (the owner's of 11-09), not at the
      // next copy taken in their repository; then the marks' holds past their time go, and again every few hours.
      void sweepCopiesAtStart();
      void sweepVerificationCopies().catch((/** @type {any} */ e) => log("warn", `Could not clean up verification copies (${e?.message || e})`));
      marksSweep = setInterval(() => void expireMarks(), MARKS_SWEEP_EVERY_MS);
      marksSweep.unref?.();
    }
    return {
      answering: await answering,
      // Where memory's engine stands as the server starts: the CLI says when it is installing.
      engine: memory.engineNow(),
      memoryAt,
    };
  };

  const api = {
    /** The data folder is another machine's now: every program Filament started is ended, as each may write there; nothing is saved. */
    abandon: () => {
      const ends = [() => memory.abandon(), () => outsideFeed.abandon(), () => appSql.stop(), () => moves.stop(), () => agentLoop.cutAll(), ...agentBridges.map((b) => () => b.shutdown()), () => codingAgents.stopAll(), () => disposeBackgroundShells(), () => terminal.stopAll(), () => scripting.stop(), () => dashboards.stop(), () => copies.stopAll(), () => connectors.close(), () => browsers.stop()];
      return Promise.race([Promise.allSettled(ends.map(async (end) => end())).then(() => endsCarriedOut(KILL_MS)), new Promise((r) => setTimeout(r, ABANDON_MS))]);
    },
    // `memory` is exposed for the same reason `usage`, `ops` and `acp` are: tests and scratch rigs need to reach the
    // service to seed or stub it (e.g. `engineLive()`, which reports the engine's in-flight call count and cannot be
    // made non-zero without a real Mnemosyne sidecar running). Nothing in the request path depends on it.
    get config() {
      return config.get();
    },
    usage,
    ops,
    events,
    mcpEvents,
    runs,
    memory,
    // The turn lock, for the same reason: a test holds a chat's turn the way a harness turn or a move holds it.
    sessionTurns,
    // The native sessions, for the same reason: a test makes a create fail after its worktree was made.
    sessions,
    // The sub-agents' registry, for the same reason: a test calls the agent tool's launch as a turn's loop does.
    subagents,
    // Parallelize tasks for a chat, and whether its writing launches wait on the card, for the same reason: a test reads
    // them as a chat's launches and its agent's prompt do.
    parallelFor,
    holdsWriters: holdsWritersNow,
    // The task graphs' runner, for the same reason: a test puts a chat's graph in place as its tasks tool does.
    graphs,
    // The Spaces and the machines' feeds of them, for the same reason: a test writes a watch's lines as a kept
    // dashboard's watch does, and pulls the feeds now instead of waiting on the clock.
    spaces: spaceStore,
    spaceMachines,
    group,
    groupKeeper,
    link,
    gitLogins,
    memorySync,
    sameSync,
    // A watcher's guidance, for the same reason: a test sends one as a watcher's chat's agent will.
    get guidance() {
      return guidance;
    },
    // The chats' letters, for the same reason: a test writes one as a chat's agent does.
    letters,
    // The threads on other machines, for the same reason: a test reads what a thread's follower knows of it.
    get remoteThreads() {
      return remoteThreads;
    },
    // The worktree templates' copies, for the same reason: a test waits on a copy's end instead of on the clock.
    copies,
    // The copies another machine's agents work in here (services/copies.js), for the same reason: a test takes one as a
    // launch from there does.
    remoteCopies,
    // The devices let in here, for the same reason: a test lets one in for its machine's key, as the group's door does.
    devices,
    // The copies of projects between machines, for the same reason: a test opens one as a chat's going on there does.
    moves,
    // The chats' packages, and which chats are another machine's, for the same reason: a test moves a chat as that does.
    chatPackages,
    chatHandover,
    moveSteps,
    chatOwners,
    // The providers' health, for the same reason: a test teaches a model a ceiling as a 429 does, the only cap a call
    // holds to.
    health,
    // What the start sent the chats a restart cut a turn off in (TG2-D83): a test waits on it instead of on the clock.
    get resumedAtStart() {
      return resumedAtStart;
    },
    // What the start's sweep did with the chats it owed a wake (sessions/owed-wakes.js), for the same reason.
    get owedWokenAtStart() {
      return owedWokenAtStart;
    },
    // The live-words hub, for the same reason: a test sees that it let go of a turn's words when the turn ended.
    liveWords,
    // What turns owe Filament's next tool answer to their agents, for the same reason: a test counts what a turn owed.
    toolTails,
    // Until Filament's looks at what a chat's coding agent read are taken, for the same reason: a test changes a file
    // the agent read only once Filament saw it as the agent did, as a person's change comes after.
    sightingsTaken: agentTurn.sightingsTaken,
    // What is still open for each chat's main agent, for the same reason: a test sees that a turn's end let go of its record.
    stillOpen,
    // The coding agents' accounts, for the same reason: a test hears an agent's report as its bridge passes it on.
    accounts,
    // Filament's own updates of the coding agents, for the same reason: a test holds a chat's turn as an agent's move at
    // a release's first start does.
    agentUpdates,
    // The chats' browsers, for the same reason: a test drives a chat's pages as the browser tool does.
    browsers,
    log,
    // Anonymous telemetry: its state for Settings, and a look now once the notice is shown.
    telemetry,
    acp: bridge,
    codex: codexBridge,
    mcp,
    start() {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(config.get().server.port, config.get().server.host, () => {
          server.off("error", reject);
          const listenedAt = performance.now();
          boundAt = /** @type {import("node:net").AddressInfo} */ (server.address());
          const port = boundAt.port;
          config.listensOn(port);
          listening = { host: config.get().server.host, port };
          // Its port at the other loopback address too, before the start is done: a browser here is paired after it, the
          // desktop app's Open in browser too, which may ask as soon as /api/state answers (x51).
          const twinUp = holdTwin(boundAt.address, port);
          twinSettled = twinUp;
          // This start's owner key, in its file before the command line finds Filament by the next.
          owner.listen(port);
          // Where the command line finds it (cli/listening.js): its address, its process, its version.
          try {
            writeListening(dataDir, { host: config.get().server.host, port, pid: process.pid, version: VERSION, startedAt: Date.now() });
          } catch (/** @type {any} */ e) {
            log("warn", `the command line's listening.json could not be written (${e?.message || e}): \`filament status\` reads the config's port instead`);
          }
          telemetry.start();
          // A listener open beyond this machine with no folder in agentLoop.roots works, and is said plainly as it starts.
          const exposed = exposedWords(config.get());
          if (exposed) log("warn", exposed);
          // Any program here let in with no key is said as it starts (http/guards.js `loopbackTrusted`).
          if (loopbackTrusted(config.get().server))
            log("warn", 'server.loopbackTrust is "legacy": any program on this computer — another account\'s too — reaches Filament\'s admin API as you, with no key. Settings › Machines sets it back to the owner key.');
          // The bash hand's spill files a Filament that was killed before its stop left behind, past their 30 minutes.
          const swept = sweepSpills();
          if (swept) log("info", `removed ${swept} command output file${swept === 1 ? "" : "s"} an earlier Filament left in the temp folder`);
          // What the watcher of Filament's commands stopped as the last Filament here ended without stopping them, said
          // once (adapters/tools/shell-reaper.js); and where it says so at this one's end, and who hears of its faults.
          const reaped = reapedWords(join(dataDir, SHELLS_REAPED));
          if (reaped) log("warn", reaped);
          watcherReports({ file: join(dataDir, SHELLS_REAPED), log: (l, t) => log(l, t) });
          // Where Windows' own process table cannot be read here, which leaves ending processes to WMI (t-wmi-stop); and
          // its helper, found or made now rather than at the first process ended.
          procTreeReports({ log: (l, t) => log(l, t) });
          makeHelperSoon();
          awake.start();
          // The coding agents' folders no install names: an update's old version, an install stopped half way.
          // git's door open before any chat's turn goes on.
          void gitLogins.start().catch((/** @type {any} */ e) => log("warn", `git accounts: could not start (${e?.message || e})`));
          const agentsSwept = installs.sweep().catch((/** @type {any} */ e) => log("warn", `agents: the coding agents' folders could not be swept as Filament started (${e?.message || e})`));
          // At a release's first start, each agent moves to the program it was tested with before its turns go on: the
          // cut turns below, which go on once memory has opened, wait for it in their chats, as any turn on it does. Its
          // installs begin once the sweep is done, which would take a folder they write into.
          void agentUpdates?.beforeTurns(agentsSwept);
          // Claude Code's own CLI this Filament pins, installed where it isn't yet; a start of Claude Code waits for it.
          void agentsSwept.then(() => claudeCli.ensure());
          // Their newer versions looked for, two minutes from now and every six hours (Settings › Coding agents).
          agentUpdates?.start();
          // The models a sub-agent's launch reads (HarnessV4_Tasks E23): read now, so the first launch finds its
          // model's efforts.
          void modelBook.fresh();
          // How many models can answer, so `--open` lands where the person can start (LD-D1). A catalogue that could
          // not be read is none: `GET /api/state` says why.
          const answering = catalogueNow()
            .then((models) => modelsThatAnswer(config.get(), models, accounts).length)
            .catch(() => 0);
          // The network's listener, where server.lan asks for it: a port it cannot have is said on its row, never a
          // start that fails.
          const lanUp = Promise.all([lan.apply(config.get().server?.lan), artLan.apply(config.get().server?.lan)]);
          // The lines before anyone may ask which machines there are: a window away from home has no other way to one.
          void lanUp.then(() => link.start());
          // The tailnet, where server.tailscale asks for it: Tailscale's command line may take its while, which the start
          // never waits on — Settings › Machines says how it went.
          void tailnet.apply(config.get().server?.tailscale);
          const embedUp = embed.apply(embedNow);
          afterListening(answering).then(
            async ({ memoryAt, ...now }) => {
              await Promise.all([lanUp, twinUp, embedUp]);
              doorsWork();
              resolve({
                host: config.get().server.host,
                port,
                created: config.loaded.created,
                configFile: config.loaded.file,
                lan: lan.state(),
                embed: embed.state(),
                ...now,
                // Where a start's time went, in ms since its process began (the CLI's `started in` line): listening, and
                // memory open, which the front door's requests that read it wait on.
                took: { listening: listenedAt, memory: memoryAt, ready: performance.now() },
              });
            },
            reject,
          );
        });
      });
    },
    // Stop in order: refuse new model requests, let the turns in flight finish (agent turns take time; cap 20 s), then
    // close the agents and every connection. A chat flowing through Filament at that moment is cut only after the cap.
    // Asked again while it stops, it is that same stop.
    /** @returns {Promise<void>} */
    stop({ drainMs = DRAIN_MS } = {}) {
      if (stopsNow) return stopsNow;
      // The chats whose harness turn runs now, before the drain fails or cuts them: the next start goes on with them
      // (HarnessV3-TaskGraph-v2 TG2-D85), and with what memory's open has not sent on yet (`noteAtStop`).
      try {
        noteAtStop(sessions.running());
      } catch (/** @type {any} */ e) {
        log("warn", `sessions: the turns running at the stop could not be noted (${e.message})`);
      }
      // The routines and the watchers start nothing more, before the doors close (r-itself, 11-12): until now they
      // stopped once the drain was over, so a turn that ended inside it was heard by its watcher, whose wake the turns
      // route refused (503), and what it heard went with that failure. Heard from here on, it waits in the Space, and
      // the next start's routines take it up; a run under way still has its end read as its chat lets go.
      routines?.stop();
      draining = true;
      // No chat goes on by itself from here: a wake on its way would post to an address that may soon be another's.
      waker.stop();
      goalWaker.stop();
      // Nor does a watcher's program run on through the drain: its tree is stopped at once, and waited for with the watchers below.
      void scripting.stop();
      telemetry.stop();
      // No agent's update starts from here, and one being installed or checked ends with what it started: its folder
      // goes at the next start.
      agentUpdates?.stop();
      // The task graphs start nothing more — a sub-agent launched now could make no call — and their turns stop
      // waiting on them (HarnessV3-TaskGraph G2-9).
      graphs.shutdown();
      // The flows move on no more: what the stop cuts says so at the next start (FL-D19), not as a stop of the person's.
      flows.close();
      // Running sub-agents are cut now, while the drain still lets each end and leave its session a notice (BUG-26):
      // one mid-call when the cap ran out used to die with the process, unannounced.
      subagents.shutdown();
      const t0 = Date.now();
      return (stopsNow = new Promise((resolve) => {
        // Async and awaited: the daily-usage stores write asynchronously now (a synchronous 6.7 MB write blocked the
        // event loop for ~18 ms every 1.5 s under load), so exiting without waiting could cut the last write and lose
        // usage data. Bounded by a race, because a hung filesystem must never stop the proxy from shutting down.
        const finish = async () => {
          // The turns still running are the stop's to cut from here, before any agent closes: each keeps the mark a
          // restart reads, whether its agent's exit or memory's close comes first (memory `cutAtStop`), and its chat is
          // noted for the next start beside those the stop noted as it began — a turn a coding agent began by itself
          // during the drain among them, which no door refused (`noteAtStop`).
          memory.cutAtStop();
          try {
            noteAtStop(sessions.running());
          } catch (/** @type {any} */ e) {
            log("warn", `sessions: the turns the stop cuts could not be noted (${e?.message || e})`);
          }
          // The native loop's turns still running are cut now, as a hang-up cuts them, never as the person's Stop: what
          // each runs ends with it — a command in the chat's folder that would hold it till Filament's process ended —,
          // and a session's turn keeps its work as a failed one, which the next start goes on with (t-stop-loop). Waited
          // for below.
          const loopsCut = agentLoop.cutAll();
          // A sign-in under way stops first: Cursor's waiting on its page, Codex's in an app-server about to close.
          await Promise.race([logins.stopAll(), new Promise((r) => setTimeout(r, 3000).unref())]);
          // So does an agent's install: its folder is deleted at the next start.
          codingAgents.stopAll();
          // Its agents end with their trees, waited for beside the background shells below: on Windows a folder an agent
          // works in stays held until its process has ended, and whoever stopped Filament may remove it next
          // (t-idle-eperm). Each end has its own limit — an agent's kill KILL_MS, a terminal's command stop STOP_MS —, inside
          // the shells' race below.
          const agentsEnded = Promise.all(agentBridges.map((b) => b.shutdown()));
          // The cut turns end, the loop's and the chats', before what keeps the chats' owed wakes stops: what one gives
          // back as it ends that no history holds — the news a loop's turn cut in its first call had taken (turn.js
          // `startTook`) — the next start hears only if it is kept. What a chat's message carried stays in the cut turn's
          // message, which the next start's history holds (sessions/service.js `carriedEnded`). The cut ends foreground
          // commands alone, so nothing this stop clears is kept as owed. A loop's turn ends at once but for its round's
          // last snapshot, a coding agent's as its agent's kill does: KILL_MS.
          await Promise.race([Promise.all([loopsCut, sessions.turnsEnded()]), new Promise((r) => setTimeout(r, KILL_MS).unref())]);
          // The background shells die with the proxy: a dev server Filament started should not outlive Filament. So do
          // the bash hand's spill files, whose removal timers would die with it (HarnessV3-FixRound F1 item 1). The stop
          // is awaited — on Windows it scans for what Git Bash forked (HarnessV3-Tools TL-D3) — as long as it can take
          // (SHELLS_STOP_MS, and a moment more): one given up on sooner was cut with Filament's process, and left the
          // command running (3 s did, where a stop takes 4 s idle, 8 s with 40 forks). Whoever asked for this stop waits
          // for it as long as it can take (core/stop-limits.js STOP_WAIT_MS).
          stopWaking();
          stopEasingOnWalls();
          stopEasingOnPlans();
          stopEnvPass();
          stopSealed();
          stopHiding();
          stopGitLogins();
          stopLogLost();
          stopWeighingStretches();
          stopTellingCommands();
          stopKeepingCommands();
          stopTellingComeBacks();
          // What the chats are owed a wake for stays kept as it stands: what this stop clears is not theirs to lose.
          stopKeepingUntold();
          stopKeepingComeBacks();
          owedKeeper.stop();
          idleWake.dispose();
          sessions.endIdleRoom();
          handOn?.close();
          // So do the commands another machine's agents run here (http/admin/exec.js), stopped now rather than as their
          // streams close below, which no wait would follow.
          const othersEnded = Promise.all([...atStop.keys()].map((fn) => fn().catch(() => {})));
          await Promise.race([Promise.all([disposeBackgroundShells(), agentsEnded, othersEnded]), new Promise((r) => setTimeout(r, SHELLS_STOP_MS + 1000).unref())]);
          stopShellWindows();
          // Drain updates that arrived as the agents exited, then keep old timers off the next instance's files.
          const saved = Promise.all([accounts.saved(), ...agentBridges.map((b) => b.finishSaves())]);
          await Promise.race([saved, new Promise((r) => setTimeout(r, 3000).unref())]);
          // A worktree's copy ends where it is, its record saying Filament stopped (HarnessV4_Four_Plan FOC-70).
          await Promise.race([copies.stopAll(), new Promise((r) => setTimeout(r, 3000).unref())]);
          // A chat's move stops where it is, before memory and its copy's process do: the next start goes on from there.
          await Promise.race([Promise.all([chatHandover.stop(), chatCalling.stop(), bringBack.stop(), handoverThere.stop()]), new Promise((r) => setTimeout(r, 3000).unref())]);
          disposeSpills();
          // Flush whatever calibration was learned this run (debounced otherwise) — this instance's file only.
          disposeTokenCalib(calibFile);
          // The catalogue's pending save is written now, and nothing after (an unref'd timer died with the process,
          // or wrote into a data dir already removed).
          closeModelCache();
          // Memory closes once an open under way as the stop came has ended, or after 3 s. An open still going then keeps
          // no turn from here on and settles nothing more (`memoryClosing`, set before the note below, so the note holds
          // every turn the open kept): what it has not settled stays on disk for the next start.
          await Promise.race([Promise.all([openingNow?.catch(() => {}), safeCopies?.stop()]), new Promise((r) => setTimeout(r, 3000).unref())]);
          memoryClosing = true;
          // The turns the open kept since the stop noted its chats, and the resumes not taken yet: the next start goes on
          // with them too.
          if (keptAtStart.length)
            try {
              noteAtStop([]);
            } catch (/** @type {any} */ e) {
              log("warn", `sessions: the turns the start kept could not be noted for the next one (${e?.message || e})`);
            }
          // The watchers that look by themselves stop before memory and the Spaces close: none writes a cursor after.
          asking.stop();
          stopWatchingTurns();
          stopWatchingCommands();
          committing.stop();
          filing.stop();
          // A watcher's program is stopped with its whole tree, which is waited for: it runs as the person, and none outlives Filament.
          await Promise.race([scripting.stop(), new Promise((r) => setTimeout(r, 3000).unref())]);
          posting.stop();
          ownTimes.stop();
          // The threads on other machines are followed no more: none writes its cursor after memory closes.
          remoteThreads?.stop();
          finishedMarks.stop();
          // Awaited BEFORE the flush below. memory.shutdown() now waits for the engine's async stop(), which records
          // the last operation the engine will ever emit; flushing first lost it. Found by watching a real scratch
          // shut down gracefully and finding no stop operation in ops.jsonl.
          try {
            await memory.shutdown();
          } catch {}
          stopCensus();
          // The run files' writes still queued land before the stop ends: waited for with the flush below.
          const runsClosed = runs.close();
          stalls.stop();
          loopHealth.stop();
          spaceStore.stop();
          spaceMachines.stop();
          unhearPerson();
          await groupKeeper.stop();
          await link.stop();
          push.stop();
          await Promise.race([Promise.all([memorySync.stop(), sameSync.stop()]), new Promise((r) => setTimeout(r, 3000).unref())]);
          await gitLogins.close();
          clearInterval(spaceFilesSweep);
          if (copiesSweep) clearInterval(copiesSweep);
          if (marksSweep) clearInterval(marksSweep);
          // A button running stops with its tree, its run kept as it ended.
          await Promise.race([dashboards.stop(), new Promise((r) => setTimeout(r, 3000).unref())]);
          stopRoutinesAsks();
          stopThreadStretches();
          guidance?.stop();
          stopGuidanceBus();
          stopSayingWatchers();
          stopWatchingBus();
          mcpEvents.close();
          stopWatchingShells();
          watching.stop();
          // The terminal pane's shells end too, their ends waited for with the rest below (the service's `ending`).
          void terminal.stopAll();
          // Chrome on this machine, where it held the agent's pages, stops with Filament; so does the look for unused tabs.
          browsers.stop();
          browserHost.stop();
          results.close();
          // The apps' databases are let go with their process.
          await Promise.race([Promise.all([appSql.stop(), moves.stop()]), new Promise((r) => setTimeout(r, 3000).unref())]);
          // The sessions' MCP servers go with their whole process trees, each close bounded on its own; awaited, so a
          // folder one of them worked in is free when Filament has stopped (HarnessV3-Readiness RD1 d). The coding
          // agents' chats' servers, which Filament's door holds, too.
          await Promise.race([Promise.all([agentLoop.close(), spaceTools?.close(), connectors.close()]), new Promise((r) => setTimeout(r, 3000).unref())]);
          for (const c of sseClients) c.end();
          // Bounded by a race, because a hung filesystem must never stop the proxy from shutting down. The op log is
          // in the race too: the operations most likely to be in flight here are the last ones ever recorded — the
          // "shutdown requested" event itself and anything a finishing job emits during the drain. So are the run
          // files: their last lines (each turn's run-end) were asked for as the turns ended.
          try {
            await Promise.race([
              Promise.all([Promise.resolve(usage.flush?.()), Promise.resolve(ops.flush?.()), runsClosed]),
              new Promise((r) => setTimeout(r, 3000)),
            ]);
          } catch {}
          ops.close();
          try {
            removeListening(dataDir, process.pid);
          } catch {}
          try {
            owner.close();
          } catch {}
          unkeepData();
          unwithhold();
          // The network's listener closes with what it holds open: a device's terminal, its stream.
          embedDoor.close();
          siteMessages.close();
          workNow.stop();
          phoneNotes.stop();
          chatFeed.stop();
          awake.stop();
          await Promise.race([Promise.all([outsideFeed.close(), lan.close(), artLan.close(), tailnet.close(), embed.close()]), new Promise((r) => setTimeout(r, 2000).unref())]);
          // Last, what Filament began ending and that still ends is waited for (kill-tree.js `endsCarriedOut`): an agent's
          // terminals, ended as it exited; a kill begun before the stop; the terminal pane's shells; a command a stream's
          // close stopped. Nothing Filament started holds a folder as its stop returns (t-stop-all).
          await endsCarriedOut(KILL_MS);
          // What Filament told the watcher of its commands is written through before its process ends: a line cut then
          // has it look again, as Filament ends, for commands a stop ended.
          await flushWatcher();
          if (twin.listening) {
            twin.close();
            twin.closeIdleConnections?.();
          }
          server.close(() => resolve());
          server.closeIdleConnections?.();
          setTimeout(() => {
            twin.closeAllConnections?.();
            server.closeAllConnections?.();
            resolve();
          }, 2000).unref();
        };
        const tick = () => {
          // A turn that only waits for the person has nothing to finish: the drain is for the work beside it.
          if (usage.live().every((/** @type {any} */ r) => runs.besideAsks(String(r.id))?.length === 0) || Date.now() - t0 > drainMs) {
            finish().catch(() => resolve());
          } else setTimeout(tick, 250);
        };
        tick();
      }));
    },
  };
  return api;
}

// The config diff lives in services/config/diff.js (Phase 4.2); re-exported for the tests that learned it here.
export { describeDiff } from "./services/config/diff.js";
