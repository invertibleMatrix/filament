---
name: filament-setup
description: Set Filament up, or find what is missing, with its own command line and Settings — status, models, API keys, coding agents (Claude Code, Codex, Cursor, Qoder, Antigravity) and their accounts and sign-in, memory's model, settings by path, the desktop app, where things live, exit codes and troubleshooting. Load it when the person asks how to connect a key or an agent, why no model answers, how to change a setting, or to check their setup.
---

# Setting Filament up

Filament names its command line (`… --help`) in your Environment section — or, for a coding agent (Claude Code,
Codex…), in what Filament's server tells you as it connects. Every command below is that line with the command after
it; `filament` stands for it here.

## In seven lines

1. Look first: `filament status` says what runs, what answers, which keys and coding agents are set up, and memory.
2. A key is the person's to type. Never ask for one in the chat, never put one on a command line: they run
   `filament keys add <provider>` in a terminal of their own (it shows stars), or Settings › Providers › **Add a
   provider**.
3. A sign-in is the person's too: `filament agents sign-in <id>` opens their browser, or gives them a line to run.
4. Change nothing the person did not ask for. Say the command, what it will do, and let them say yes.
5. Read the exit code: 0 done, 1 failed, 2 typed wrong, 3 no Filament answers, 4 needs the person (a terminal, a
   browser), 5 busy (a turn runs), 6 another Filament of this data folder starts or runs, 130 stopped.
6. Never run `filament stop`, `restart` or `update`, and never start a second Filament: your own turn runs inside this
   one (each is refused with exit 5, or cuts your turn with `--force`). Tell the person the command instead.
7. While the desktop app runs, a change that lets agents do more unasked (Full access, a rule, a root folder, keys)
   is refused from a shell (403): it needs the person's press in the app. Say where the switch is.

## What each command is for

| Ask | Command | Changes nothing? |
| --- | --- | --- |
| Where it stands | `filament status [--json]` | yes |
| The models a chat can run on | `filament models [--json]` | yes |
| The coding agents, each account and who it is signed in as | `filament agents [list]` | yes |
| The providers with a key (masked) | `filament keys [list]` | yes |
| Memory, and the model it learns with | `filament memory [show]` | yes |
| The newest chats | `filament chats [--json]`, `chats archived` | yes |
| A chat's turn stopped; a chat archived or back, pinned or let go, renamed | `filament chats stop\|archive\|unarchive\|pin\|unpin <id>`, `chats rename <id> <title>` | no |
| One setting | `filament settings get <path>` | yes |
| What a chat, a project's chats or every new chat runs with, and where each value comes from | `filament settings show --chat <id>`, `--project <folder>` or `--defaults` (`--all`, or a setting after `show`) | yes |
| Everything checked: config, the running server, every agent | `filament doctor` (`--turn` runs one real word per agent and costs a little; `--agent <id>`) | yes, once the data folder exists (see below) |
| The data folder and config file | `filament where` | yes, once the data folder exists (see below) |
| A provider's key | `filament keys add [provider] [--plan <id>] [--prefix <name>] [--no-test]` — the person runs it | no |
| Is that key right | `filament keys test <id>` | no — it calls the provider |
| Remove a key | `filament keys remove <id> [--also]` (asks; `--also` takes its routes) | no |
| A provider's fields: address, key set or not, prefix, billing, the models it hides, the routes that name it | `filament keys show <id>` | yes |
| A provider's field changed (its name, switch, address, billing, hidden models, prefix…), a new key, its headers | `filament keys set <id> <field> <value>`, `keys set <id> key` (stars, or `--key-stdin`), `keys set <id> headers --json-stdin` (skill **filament-proxy**) | no |
| Where each model goes first, its backups, failover | `filament routes`, `routes show <model>` | yes |
| A model's backups set | `filament routes backups <model> <provider>=<model there> …` (`--none` for none) | no |
| Find, install, connect a coding agent | `filament agents detect`, `agents install <id>`, `agents connect <id>` | no |
| Sign an agent in, check, out | `filament agents sign-in <id> [--account <name>] [--way <id>] [--no-open]`, `agents check <id>`, `agents sign-out <id>` | no |
| An agent off | `filament agents off <id>` | no |
| An agent's accounts: one added beside its Default, renamed, turned off or on, removed | `filament agents account add <id> <name>`, `account rename\|on\|off\|remove <id> --account <name>` | no |
| The model a Space's agents run on, its effort, what an app's ask does; a routine's model | `filament space settings [--project <folder>]`, `space set model\|effort\|asks <value> [--project <folder>]`, `space routines --project <folder>`, `space routine <id> model <name> --project <folder>` (skill **filament-spaces**) | `settings`, `routines` and `routine <id>` only read |
| Memory on or off, its model | `filament memory on`, `memory off`, `memory model <name, auto or off>` | no |
| A setting changed | `filament settings set <path> <value>` | no |
| The saved agents and teams, one whole | `filament library agents`, `library agents show <tag>`, `library teams`, `library teams show <key>` | yes |
| A saved agent or a team made, changed, removed, or used by your agent | `filament library agents add\|edit\|remove\|use <tag>`, `library teams add\|edit\|remove\|use <key>` (skills **filament-agents**, **filament-teams**) | no |
| The connectors, skills and plugins at a place, the saved flows | `filament library connectors`, `library skills`, `library plugins`, `library flows` (`--chat <id>`, `--project <folder>`) | yes |
| A connector added, changed, switched, tested or removed; a skill added, written, switched or removed; a plugin switched; a saved flow drafted into a chat | `filament library connectors add\|edit\|on\|off\|test\|remove <name>`, `library skills add\|write\|on\|off\|inherit\|remove`, `library plugins on\|off <id>`, `library flows draft <key> --chat <id> <goal>` (skills **filament-tools**, **filament-flows**) | no |
| A chat's setting, a project's or every new chat's (effort, mode, the model new chats start on) | `filament set <setting> <value> --chat <id>`, `--project <folder>` or `--defaults`; `--unset` for the layers below | no |
| Open the harness in a browser, paired | `filament open [console] [--no-open]` | no |
| Send a chat a message | `filament chat [--chat <id>] [--model <name>] [--folder <path>] <message>` | no |
| The whole walk-through | `filament setup` — the person runs it, at a terminal | no |
| The inbound key other tools use | `filament print-key` (masked; whole only with `--reveal` at the person's terminal) | yes, once the data folder exists (see below) |

`where`, `doctor` and `print-key` read the data folder themselves, not the running Filament: where it has no
`config.json` they make the folder, a `config.json` with a new inbound key, and `secret.key`. With `--data-dir` or
`FILAMENT_DATA_DIR` naming a folder that does not exist yet, that is a new Filament's folder, so run them there only
when that is what the person wants.

Your shell runs only these without asking, and only with `--json` or `--help` as flags: `status`, `models`, `chats`,
`agents [list]`, `keys [list]`, `keys show <id>`, `routes [list]`, `routes show <model>`, `memory [show]`, `settings
get <path>`, `help`, `--version`. Every other command, and
any other flag (`--machine`, `--data-dir`), asks the person first, and should. Nothing these print holds a key: a key
shows as `set`, its masked part only at the person's own terminal, and a header's value never.

Another machine's Filament: `--machine <name>` after `filament connect` (skill **filament-machines**). A server's
`service` and `update`: skill **filament-servers**.

## Settings by path

`filament settings get|set <path> <value>` reaches the sections `server`, `agentLoop`, `observability`, `alerts`,
`memory`, `ui`, `telemetry` and `experimental`, the request rules (`rules.resilience.failover`, `rules.cache.ttl`,
`rules.effort.default`…, as the console's Rules page sets them; a provider's or a route's own overrides stay the
console's), and `sessions.resumeAfterRestart`, `sessions.idleWakeMinutes`, `sessions.commitTrailer`. A value is true,
false, a number, JSON or words. A credential is never set here (nor `rules.headers.set`, the headers every request is
sent with), and a host or port change takes effect at the next restart.

- **New chats' permission mode** is Settings › Permissions › **New chats start in** (Read-only, Ask before changes,
  Edit automatically — the default —, Full access); it writes your defaults' `loop.permissions`, which
  `settings set` does not reach.
- Settings pages and their paths (the harness's gear): **Providers** (failover *Use backups when a provider fails*),
  **Coding agents**, **Permissions**, **Instructions**, **Language servers**, **Context**, **Memory** (its model
  `memory.models.summarizer`, `memory.folder`), **Connect other apps** (`server.host`, `server.port`,
  `server.requireAuth`, `server.allowedHosts`, the inbound keys), **Remote access** (`server.lan.*`,
  `server.tailscale.*`, `server.loopbackTrust`), **Agent loop** (`agentLoop.roots`, `agentLoop.readerModel`,
  `agentLoop.envPass` — variables passed to commands —, `agentLoop.subagents.workspace`, `sessions.resumeAfterRestart`,
  `sessions.idleWakeMinutes`, `sessions.commitTrailer`), **Data and privacy** (`observability.storeBodies`, alerts
  such as `alerts.dailyCostUsd`, which only warns, `telemetry.enabled`), **Experimental** (`experimental.nameChats`,
  `experimental.parallelizeTasks`, `experimental.cursorSdk`, `experimental.teams`, **Use memory**, and **Weigh your
  messages aside**, which is `loop.steerFork` in your defaults for new chats, no `experimental.*` path), **About**.
- New chats' pages have *Applies to*: all chats, a Space or a project. Saved agents, teams, skills and connectors are
  in the **Library**, not Settings.
- Experimental's switches, telemetry and memory on or off are the person's choices: change them only when asked.

## Coding agents

| Agent | Install | Its own sign-in | Model names |
| --- | --- | --- | --- |
| Claude Code | `npm i -g @agentclientprotocol/claude-agent-acp` (needs Claude Code) | `claude auth login` | `claude-code/<model>` (`sonnet`, `opus`, `opus[1m]`, `haiku`) |
| Codex | `npm i -g @openai/codex` | `codex login` | `codex/<model>[-<effort>]` |
| Cursor | its installer from cursor.com | `agent login` | `cursor/<id>` |
| Qoder CLI | `npm i -g @qoder-ai/qodercli` | `qodercli login` | `qoder/<model>` |
| Antigravity | **Install** on its card (Filament downloads it), or `filament agents install antigravity-acp` | the card's sign-in | `antigravity/<model>` |

- Claude Code, Codex and Cursor are on where their command line is found; Qoder starts off until **Connect**.
  `filament agents detect` looks again. Gemini CLI is retired in favour of Antigravity.
- A subscription (Claude Pro/Max, ChatGPT Plus/Pro/Team) works only through its own agent: sign the agent in and use
  `claude-code/…` or `codex/…`. A pay-per-token API key goes on a provider instead.
- **Accounts**: an agent can keep several (Settings › Coding agents › **Add account**); `--account <name>` picks one.
  An account **Turned off** is the person's choice — its sign-in is kept, no chat runs on it —, never a sign-in
  missing: leave it off, and sign in none they did not ask for.
- Filament gives each agent its own tools (task graph, memory, the agent tool, Space…) over MCP, and turns off the
  agent's own sub-agents where the chat has Filament's agent tool.
- Each chat is one agent session, kept across restarts; `/sessions` and `/resume <id or words>` find one again.
- Effort: Claude Code's effort option, Codex's `-<effort>` suffix (`codex/<model>-high`), Cursor's words in the model
  name (`-xhigh`, `-fast`). A million-token window: the `[1m]` variant (`claude-code/opus[1m]`).

### Settings › Coding agents, step by step

1. **Add a coding agent** lists the ones Filament knows, then ACP's registry's by name (a search field): each with
   **Connect**, **Install…**, or the page to get its installer. **Detect installed agents** looks again.
2. A connected agent's card: what it does in a chat (a chip per capability), its models (**Refresh**; each with
   **Agents at once**), and its accounts. An account's row: who it runs as, a meter per plan window and when it was
   heard, **Sign in**, **Sign out**, **Use a reset credit** where its plan is spent and it holds one, **Check now**, and
   in its menu **Sign in again**, **Rename**, **Remove**, **Turn off** (from a shell: `filament agents account
   rename|on|off|remove <id> --account <name>`; the Default keeps its name and stays).
3. **Add account** names one and signs it in at once (from a shell: `filament agents account add <id> <name>`, then
   `filament agents sign-in <id> --account <name>`).
4. The card's menu turns the agent off (accounts kept; **Turn on** brings it back), links its docs, and for one Filament
   installed says its version, updates it and removes it.

- **Antigravity** (`antigravity/<model>`): **Install** on its card (Google's agy CLI from Google's release feed,
  checked by SHA-512); **Update** then **Refresh** for a new model. Sign in with Google, Gemini Enterprise, a Gemini API
  key or Agent Platform, on its one account (its Default: Antigravity keeps one Google sign-in on a computer, so no
  account is added beside it). Filament reads nothing of its plan's quota: when an allowance runs out, Antigravity's
  own words say until when, and only that model group stops (Claude and GPT share one, Gemini has its own). It answers
  in the person's chats alone — never a routine, a watcher, an app's ask, a goal's rounds, the command line or another
  program: Google suspends accounts it finds used for automation, so offer another model for those. Modes: Default,
  Accept edits, Plan, Auto where the account offers it.
- **Cursor through its SDK** (`cursor-sdk/<model>`): Settings › Experimental › **Cursor through its SDK**
  (`experimental.cursorSdk`), then `npm install -g @cursor/sdk` (or the card's Install), the console's Settings ›
  Templates › **Cursor through the official SDK**, a Cursor API key, **Test**. The CLI route (`cursor/…`) needs none of
  this.
- **The model new chats start on** is Settings › General › **New chats start on**, kept for the data folder (every
  device and `filament chat` start on it), or `filament set model.name <model> --defaults`; one chat's model is its
  composer's chip.

### Why an agent's turn failed

Its request's pill in the console's Traffic names the kind:

| Kind | What happened | What to do |
| --- | --- | --- |
| `auth` | Not signed in, or the account cannot be used now | `filament agents sign-in <id>`, or another account |
| `limit` | A rate limit, an overloaded provider, a plan's window spent | Wait, **Use a reset credit**, or another account or model |
| `refusal` | The request as sent was refused (a model it does not have) | Another model; read its words |
| `overflow` | The chat no longer fits its context, or the answer ran past its output limit | Compact (`/compact`) |
| `timeout` | Its provider did not answer it in time | Send again |
| `transport` | Its process died, its pipe broke, or its provider failed | Send again; `filament doctor --agent <id>` |

### An agent's own settings (`acp.*`)

Each coding agent is an upstream whose `acp` block the console's Upstreams page edits (its card's form). They matter
most where another app uses Filament with a coding agent as its model:
- `acp.permissions`: how the agent's permission prompts are answered, `allow-all` (the default), `allow-once`,
  `read-only`, `reject`, or `ask` (the agent's own choices, put to the person).
- `acp.clientBridge`: `prompts` (the default), `full`, `native` (Claude Code through Filament's toolset), `off`.
- `acp.cwdDefault`, `acp.cwdAllowlist`, `acp.cwdFromUserMessages`: where the agent works when the client names no folder.
- `acp.sessionIdleMinutes` (240): when an idle session is let go; `acp.housekeeping` and `acp.housekeepingModel`:
  title requests answered by Filament; `acp.thoughts`, `acp.toolActivity`: how its thinking and tool calls show.

## The desktop app

- It runs Filament as its child and shows the harness in a window; closing the window leaves Filament in the tray.
  **Quit** asks while a turn runs; **Restart** is refused while one runs; a Filament that ended by itself is started
  again within seconds.
- Where a Filament of the same data folder already runs, the app attaches to it: Restart is greyed and Quit leaves
  it running.
- Tray menu: Show the card, Open Filament, **Open in browser** (paired), Open the dashboard, a row per kept machine,
  Restart Filament, Update / Restart to update, Start at logon, Notifications, Check for updates, Quit.
- Updates: the app looks a minute after start and every 6 hours; nothing downloads before **Update**; Settings ›
  About › Updates › **Check now**. It updates itself: `filament update` is for servers.

## Where things live

- Data folder: Windows `%APPDATA%\Filament`; a Mac and Linux `~/.config/filament` (or `$XDG_CONFIG_HOME/filament`); a
  git checkout uses `Filament-dev` on port 20301. `--data-dir` or `FILAMENT_DATA_DIR` names another. One Filament per
  data folder (a second start: exit 6).
- In it: `config.json` (secrets in it encrypted, `enc:v1:`), `secret.key` (never shared; moved with config.json),
  `requests.jsonl` (the request log), `owner.key` and `listening.json` while it runs, `devices.json`, `remotes.json`,
  `desktop\server.log` (what the app's Filament printed).
- Filament listens on `http://127.0.0.1:20300`. Node 22.13 or newer runs it from a checkout; the app carries its own.

## Common cases

- **No model answers** (`status` says none can): the person needs a key (`filament keys add anthropic`, `openai`,
  `openrouter`…) or a coding agent they already use (`filament agents`, then connect and sign in).
- **A key was added and chats fail**: `filament keys test <id>` asks the provider; its words say why (a 401 is a
  wrong key; a 429 a plan's limit).
- **A coding agent says not signed in**: `filament agents sign-in <id>`; `filament agents check <id>` reads it again
  after a sign-in in another terminal. Codex "not logged in": `codex login`, or the sign-in above.
- **Memory learns with nothing**: `filament memory` says why; `filament memory model <name>` sets the model it learns
  with. Not set (`auto`), it takes each chat's compaction model, else the chat's own.
- **Exit 3, or "did not take the owner key"**: the command found another data folder; use the line Filament gave
  you, with its `--data-dir` if it has one.
- **A tool gets 401**: it sends a wrong or old inbound key (`filament print-key`; the four keys before the newest
  still work). **421 "does not name this machine"**: `filament open`, or add the host to `server.allowedHosts` (a
  host added from a shell while the app runs needs the person's press there).
  **403 "owner key"** to a script: it must send the owner key; the `filament` command line does.
- **A coding agent works in the home folder**: no project folder reached it; start the chat in a folder.
- **It will not start**: "secret.key … not valid" — restore it from a backup; "config.json is not valid JSON" — fix
  the `config.json.broken-<time>` copy, or remove config.json.
- **Safari cannot open the paired link**: use Chrome, Firefox, Edge or the app.

`filament chat` ends with exit 4 where the agent it drives asks the person something with no terminal: the question
waits in the harness (`filament open`), not here.
