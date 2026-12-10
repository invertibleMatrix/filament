---
name: filament-coding-agents
description: Load it when the person asks to install, connect, sign in or update a coding agent, about an agent's accounts or plan, or why an agent's turn failed. It covers the coding agents Filament drives (Claude Code, Codex, Grok Build / Cursor, Cursor's SDK, Qoder, Antigravity): installing and connecting each, signing in and its accounts, every plan at once (Library › Accounts & limits), Settings › Coding agents step by step, updates, model names and effort, a model or effort switched while its turn runs, Filament's tools in each, why an agent's turn failed, and an agent's own `acp` settings.
---

# Coding agents in Filament

A coding agent is another program's agent (Claude Code, Codex…) that Filament runs a chat on, as it runs its own loop
on a provider's model. Filament names its command line in your Environment section, or for a coding agent in what
its server tells you as it connects; `filament` stands for that line here.

## Always

1. A sign-in is the person's: `filament agents sign-in <id>` opens their browser, or gives them a line to run. Never
   sign in an account they did not ask for, and never your own.
2. A key is the person's to type: in a terminal of their own (stars), piped in (`--key-stdin`), or one Filament keeps
   for a provider of theirs (`--from <provider id>`). Never on a command line, never in the chat.
3. An account **Turned off** is the person's choice (its sign-in kept, no chat runs on it), never a sign-in missing:
   leave it off.
4. Look first: `filament agents` says each agent, its state, who each account is signed in as, the version it runs
   and the one this Filament was tested with, and Filament's updates of it under way; it changes nothing.

## The agents

| Agent | Install | Its own sign-in | Model names |
| --- | --- | --- | --- |
| Claude Code | `npm i -g @agentclientprotocol/claude-agent-acp` (needs Claude Code) | `claude auth login` | `claude-code/<model>` (`sonnet`, `opus`, `opus[1m]`, `haiku`) |
| Codex | `npm i -g @openai/codex` | `codex login` | `codex/<model>[-<effort>]` |
| Grok Build / Cursor | `irm https://x.ai/cli/unified/install.ps1 \| iex` (PowerShell), or `curl -fsSL https://x.ai/cli/unified/install.sh \| bash` | `grok login` (your Cursor or Grok account), or an `XAI_API_KEY` | `grok-build/<model>` |
| Qoder CLI | `npm i -g @qoder-ai/qodercli` | `qodercli login` | `qoder/<model>`; Qoder CN `qoder-cn/<model>` |
| Antigravity | **Install** on its card (Filament downloads it), or `filament agents install antigravity-acp` | the card's sign-in | `antigravity/<model>` |

- Claude Code, Codex and Grok Build / Cursor are on where their command line is found; Qoder and Qoder CN are added
  off until **Connect**. `filament agents detect`, or **Detect installed agents** on the console's Upstreams page,
  looks again. GLM Agent and GitHub Copilot CLI come from **Add a coding agent**'s registry search alone. Gemini CLI
  is retired in favour of Antigravity.
- Cursor is Grok Build / Cursor: Grok Build 2.0 (its unified build, on Cursor's agent harness) signs in with your
  Cursor account at cursor.com and offers your plan's models (Grok and Composer), so Cursor's CLI is retired. A Cursor
  connection you ran or set up moved there once, at the update's first start (one an install added, off and untouched,
  just went): its models by their Grok Build names
  (`cursor/cursor-grok-4.6-medium` is `grok-build/grok-4.6-medium`), your defaults, fallbacks, chats, projects and
  agent cards with it; a `cursor/…` name a client still sends runs on Grok Build / Cursor. The left bar's card says
  what moved. A Grok Build 1.x (xAI's older installer) signs in with no Cursor account: its card says so, and its
  **Update** runs the unified installer, after which `grok update` follows that feed.
- Grok Build / Cursor runs as `grok agent --no-leader stdio`. Every call it makes comes to the chat's switch; its
  `use_tool` that reads its call or its arguments from a file (`file`, `tool_input_file`) is refused, as nothing can
  judge what it would run: it names the tool and its arguments in the call instead. Filament reads its version from
  `grok --version`, names its tools as its model reads them (Read, Shell, AskQuestion…), and its modes are `@agent`,
  `@plan` and `@ask`. The plan it proposes in plan mode (1.0's exit_plan_mode, 2.0's CreatePlan) is a card in the
  chat: **Yes, build it**, **No, keep planning** — your words go with it on 2.0's CreatePlan, else as your next
  message — or **No, drop the plan**.
- What each agent says of its context: Claude Code and Codex report how full it is after every step; Grok Build /
  Cursor reports exact tokens per model (input, cache read, cache write, reasoning, output) at each turn's end and
  names each model's window in its model list, which the chat's meter and line take as that model's; it says no fill
  of its own nor any cost, so the meter counts it.
- A subscription (Claude Pro/Max, ChatGPT Plus/Pro/Team) works only through its own agent: sign the agent in and use
  `claude-code/…` or `codex/…`. A pay-per-token API key goes on a provider instead (skill **filament-proxy**).
- Effort: Claude Code's effort option, Codex's `-<effort>` suffix (`codex/<model>-high`), Grok Build's session option
  where its models offer one (1.x on an xAI account). On a Cursor plan Grok Build / Cursor runs each model at its one
  effort (grok-4.7 at medium) and without fast: an effort or `-fast` asked for is said as not applied. A million-token
  window: the `[1m]` variant (`claude-code/opus[1m]`).
- Each chat is one agent session, kept across restarts; `/sessions` and `/resume <id or words>` find one again.
- What Filament says while an agent's turn runs (a sub-agent's report, a file someone changed) goes with its hooks
  where its session runs Filament's (Claude Code, Codex, Antigravity), read as Filament's, not the person's. The
  session holds those words from then on: neither the prompt that wakes it within the turn (a report it waited for)
  nor the next message hands its turn back to it as turns it missed.

## From the command line

| Ask | Command | Changes nothing? |
| --- | --- | --- |
| The agents, each account and who it is signed in as; each version, the tested one, updates under way; what a running turn follows of a model or effort change | `filament agents [list]` (`--json`) | yes |
| Each account's plan: its fullest window, spent until when, signed out, not installed here; how many can run a turn now | `filament agents limits` (`--json`) | yes |
| Look again for the ones installed | `filament agents detect` | no |
| Install one, in Filament's terminal | `filament agents install <id>` (`claude-code`, `codex`, `cursor`, `antigravity-acp`…) | no |
| Let Filament run it, or stop that | `filament agents connect <id>`, `agents off <id>` | no |
| Sign it in, read it again, sign it out | `filament agents sign-in <id> [--account <name>] [--way <id>] [--from <provider id>] [--no-open]`, `agents check <id>`, `agents sign-out <id>` | no |
| An account added beside its Default, renamed, turned off or on, removed | `filament agents account add <id> <name>`, `agents account rename\|on\|off\|remove <id> --account <name>` | no |
| Every agent checked, one real word each (costs a little) | `filament doctor --turn`, or `--agent <id>` for one | yes |

Your shell runs `filament agents`, `agents list` and `agents limits` without asking, with `--json` or `--help` alone; every other
command here asks the person first. `--account <name>` picks one of an agent's accounts for `sign-in`, `check` and
`sign-out`; `check` alone reads each that is on. `account remove` asks (`--yes` asks nothing); the Default keeps its
name and stays: `agents off <id>` turns it off.

## Settings › Coding agents, step by step

1. **Add a coding agent** lists the ones Filament knows, then ACP's registry's by name (a search field): each with
   **Connect**, **Install…**, or the page to get its installer.
2. A connected agent's card: what it does in a chat (a chip per capability), its models (**Refresh**; each with
   **Agents at once**), and its accounts. An account's row: who it runs as, a meter per plan window and when it was
   heard, **Sign in**, **Sign out**, **Use a reset credit** where its plan is spent and it holds one, **Check now**, and
   in its menu **Sign in again**, **Rename**, **Remove**, **Turn off** (the Default keeps its name and stays).
3. **Add account** names one and signs it in at once. A sign-in by key offers **Use <provider>'s key** where Filament
   keeps one for that provider, sent without being shown (`--from <provider id>` at a terminal).
4. The card's menu says its version and the one this Filament was tested with, updates it, turns the agent off
   (accounts kept; **Turn on** brings it back), links its docs, and removes one Filament installed.
5. **Keep coding agents up to date** (`codingAgents.autoUpdate`, on): Filament puts the versions of Claude Code's
   adapter, Codex and Antigravity this Filament release was tested with (for npm's, the whole tested tree) in its own
   folder at once, checks each offline, and moves the agent once nobody has used it for an hour, never back to an
   older version; newer releases only with **Also take newer releases** (`codingAgents.newest`) on, two days after
   they come. Filament's own update
   hands the next release's list to the Filament that runs as it downloads: those install beside it, wait for that
   release apart from what the one that runs moves to (the card says so), and that release takes them as its own,
   installed and checked already. At a release's first start each agent moves to its tested program (installed and
   checked then where it wasn't) before its chats go on: a turn on it waits, its chat and card saying so, and **Send
   without it** goes on with the program that runs. The card says how it
   goes, with **Put back**, and a version that fails to start twice goes back by itself. **Update** takes the newest
   at once, switch or not; `FILAMENT_AGENT_UPDATES=0` keeps the looks off. A first **Install** takes the tested
   version too, switch or not: npm's for the whole computer at it, Antigravity's tested download.

- **Antigravity** (`antigravity/<model>`): **Install** on its card (Google's agy CLI, checked by SHA-512);
  **Update** then **Refresh** for a new model. Sign in with Google, Gemini Enterprise, a Gemini API
  key or Agent Platform; an added account signs in in a terminal (`agy acp --login`). Its plan quota shows per model
  group (Claude and GPT share weekly and 5-hour windows, Gemini has its own; either spent stops its group), from agy's
  own `agy usage --json` (1.5.22 or later: an older agy's card says **Update** brings it), run unchanged from a copy
  of Filament's own (`<data folder>/agents/usage`, or beside an installed agy) so agy's updater never replaces the
  program (an agy that can't start from a copy runs where it is, and its updater may replace it there), and read
  again with **Check now**. agy reports
  only this computer's main Google sign-in, so the Default account alone shows it; an added account says it gets none.
  Filament never reads agy's sign-in. A turn failing on its group's spent quota holds that group's models (tried last)
  until the group has room; agy's notice of it said as the turn's one reply (*Individual quota reached. … Resets in
  86h36m34s.*, no call made) fails the turn as its error does, so a sub-agent on agy goes on to its list's next model.
  While a group is held, a sub-agent's list, a relaunch's offer, a summary's writer and a chat's wake pass over its
  models as over any model that cannot run. Once every group is spent the account reads spent, as a spent plan does,
  and agy is held whole until the first one has room again. Modes: Default,
  Accept edits, Plan, Auto where the account offers it. A copy that changed under Filament (agy run by hand updates
  itself) is said on its card, with **Update** or **Put back**. Each Antigravity chat and sub-agent runs in an agy
  process of its own, which goes once its session is let go: one agy process runs every session's hooks before any
  one's calls and tells each session the others' folders, so chats sharing one would judge and see each other's work.
  But one session lives in one process: a chat that resumes a session another chat holds (`/resume`, `#id`) goes on in
  that chat's process, as two copies of one session would each save over the other's turns; one that cannot be resumed
  there, or names nothing, leaves the chat in its own session where it lives, or a new one in a process of its own.
  Each call there is judged once, by the turn on the session it runs in, whichever chat's hooks agy ran. A call of
  agy's own sub-agent (its `invoke_subagent`), or of one a sub-agent launched at any depth, is judged by the chat whose
  turn launched the first, which waits for its end, with one card where it asks.
- **Cursor through its SDK** (`cursor-sdk/<model>`): Settings › Experimental › **Cursor through its SDK**
  (`experimental.cursorSdk`), `npm install -g @cursor/sdk` (or the card's Install), the console's Settings › Templates
  › **Cursor through the official SDK**, a Cursor API key, **Test**. Grok Build / Cursor (`grok-build/…`) needs none
  of this.

## Accounts and plans

- An agent can keep several accounts (Settings › Coding agents › **Add account**, or `filament agents account add`);
  `--account <name>` picks one. Switching a chat's account asks first, as switching its model does (skill
  **filament-chats**).
- **Library › Accounts & limits**: every account's plan at once — each window's use, an even pace's mark, its reset
  — and the chats spending it, each marked lead, thread or agent. One read over ten minutes ago is checked as the
  page opens; **Check all** and a card's ↻ are the person's press. Settings › Coding agents' account meters link there.
  Its row in the left bar draws a bar per account and how many can run now (*3/4*): red only when none can; an
  account whose agent's program isn't on this computer runs nothing here.
  `filament agents limits` says the same in words: pick an account that can run before a long job.

## A switch while its turn runs

A model or level picked while an agent's turn runs is asked on the card over the box (skill **filament-chats**):
**At its next step** or **From its next turn**. Its next step is a call of the agent's own ended with none running.

- **Codex** takes another of its models or levels there: Filament interrupts its turn (nothing undone) and its next
  turn in the same thread names the change; its model is told to go on where it left off. Where its hook after a call
  is still to come, the switch waits for it. Fast mode and the tier wait for its next turn, as does another mode.
- **Claude Code** (adapter 0.93.0 or later) **and Grok Build / Cursor** (2.0 or later): cut at that step, the session set to the change, the
  turn carried on in the same session, its mode kept. What the session refuses (a level the new model lacks among
  levels it has) is said and set back, and the agent goes on; a session that does not go back ends the turn there,
  saying why, and the next turn sets it on the chat's model and level. On Claude Code a model of another window size
  (`opus` to `opus[1m]`) waits for the next turn (its session keeps the compaction line it opened with). A model it runs in a process of its own is offered the step, and the turn
  says there that it cannot: its next turn takes it. An adapter older than 0.93.0, as it said at its start, is offered
  its next turn alone, the card saying why.
- **Antigravity, Grok Build 1.x, Qoder, Cursor's SDK, other ACP agents**: a change of their own model or level waits for
  their next turn; the card says so, and why.
- `filament agents` says which: its MID-TURN column (`inTurn` in `--json`) names what each agent's running turn
  follows (*model, effort*), as it said at its last start, else *next turn*.
- **Another engine or account** (another agent, Filament's loop, another login, another `model.window`): every agent's
  turn ends at its next step (none of its own background agents at work, never at the call that proposes a plan), and
  Filament starts the next turn there carrying what the card chose, or where nobody chose (Settings › Experimental ›
  Ask before a handoff off, the default: the change is taken at the next step with no card, a quiet line saying so)
  what the card recommends, picked as that turn starts (into an agent: `words`, `fold`, `fold+2`, `plain`;
  into Filament's loop: `send` as it is, or `fold`, every tool call folded to one line with no model call; either way,
  or a summary first: `handoff`, `side`). A `side` summary's writer is the side model, or one picked on the card for
  this switch alone. What is sent meanwhile waits; a Stop wins; a turn ending first moves nothing.
- After it: the footer, the record and memory's outcome name the model the turn ended on, and agents it launches
  after the switch run on that model. Codex counts no usage by model, so its footer names the one it ended on.
- From a shell: `filament set model.name <model> --chat <id> --now`, with `--carry <form>` for a move (and
  `--side-model <model>` with `--carry side`, the summary's writer this once); without
  `--now` the running turn goes on as it is, and its next turn takes the change, Ask before a handoff on or off. `--now` answers its own change alone:
  one waiting that also moves a setting the command did not set is refused, the setting written, for the card.

## Filament's tools in each agent

Filament gives each agent its own tools (task graph, memory, the agent tool, threads, Space…) over MCP, so what
Filament adds reaches every agent, not its own loop alone. Where the chat has Filament's agent tool, the agent's own
sub-agents are off (Claude Code, Codex, Cursor's SDK, Qoder, Copilot CLI) or refused at the call (Grok Build /
Cursor); Antigravity is only asked in words. A tool an agent's own list does not show is reached through
Filament's `mcp` tool (skill **filament-tools**).

Antigravity's own background commands (a `run_command` past its wait) hold agy's turn open until they end. Once its
answer is in and only such commands still run, Filament ends the chat's turn with that answer, as Claude Code's ends,
and never cancels it (agy's cancel ends the command). When one ends, what Antigravity says comes as a turn of its own,
*Antigravity · a background task ended*; a message sent meanwhile takes the turn over in the same session.

## Why an agent's turn failed

Its request's pill in the console's Traffic names the kind:

| Kind | What happened | What to do |
| --- | --- | --- |
| `auth` | Not signed in, or the account cannot be used now | `filament agents sign-in <id>`, or another account |
| `limit` | A rate limit, an overloaded provider, a plan's window spent | Wait, **Use a reset credit**, or another account or model |
| `refusal` | The request as sent was refused (a model it does not have) | Another model; read its words |
| `overflow` | The chat no longer fits its context, or the answer ran past its output limit | Send again (below), or Compact (`/compact`) |
| `timeout` | Its provider did not answer it in time | Send again |
| `transport` | Its process died, its pipe broke, or its provider failed | Send again; `filament doctor --agent <id>` |

- **Not signed in**: `filament agents sign-in <id>`; `filament agents check <id>` reads it again after a sign-in in
  another terminal. Codex "not logged in": `codex login`, or the sign-in above.
- **Its context filled up** ("Prompt is too long", Codex's context window exceeded), or its own compaction left it past
  the chat's line: that session can go on no further, so the agent's next turn lets it go and starts a fresh one from
  Filament's copy (which starts from the agent's summary, then what the agent kept whole outside it, such as its newest
  answer, the turn before's, or its last call), asking nothing, after a switch away and back too; where the copy is past
  the line, Filament makes room on it first. The turn's record says why. `/new` lets a session go by hand.
- **It works in the home folder**: no project folder reached it; start the chat in a folder.
- **A new model is missing**: **Refresh** on its card; for Antigravity **Update** first.

## An agent's own settings (`acp.*`)

Each coding agent is an upstream whose `acp` block the console's Upstreams page edits; it matters most where another
app uses a coding agent as its model:
- `acp.permissions`: how its permission prompts are answered: `allow-all` (the default), `allow-once`, `read-only`,
  `reject`, or `ask` (its own choices, put to the person).
- `acp.clientBridge`: `prompts` (the default), `full`, `native` (Claude Code through Filament's toolset), `off`.
- `acp.cwdDefault`, `acp.cwdAllowlist`, `acp.cwdFromUserMessages`: where the agent works when the client names no folder.
- `acp.sessionIdleMinutes` (240): when an idle session is let go; `acp.housekeeping` and `acp.housekeepingModel`:
  title requests answered by Filament; `acp.thoughts`, `acp.toolActivity`: how its thinking and tool calls show.

Installing Filament, keys, models and the rest of the command line: skill **filament-setup**. Agents on another
machine, lent to this one: skill **filament-machines**.
