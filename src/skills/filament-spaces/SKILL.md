---
name: filament-spaces
description: Load it when the person asks about a Space's board, an app or dashboard, a routine or watcher, a draft, Home, or what an agent may do in a Space. It covers a project's Space in Filament, and Spaces of the person's own: the board of tasks and lanes, What happened, apps and dashboards, drafts that only the person sends, Needs you and Home, routines (work an agent does at a time) and watchers (work woken by what happens), Reproduce it, app secrets and tokens, hooks, Space settings and a Space's model, connectors and accounts per project, Pull from…, upkeep, and the `space` tool an agent uses on them.
---

# Spaces, routines and watchers

## In seven lines

1. A Space is where a project's chats and the person plan together: who works where, on what, and what happened. It
   is not a chat's task graph.
2. A Space exists only once the person makes one (**Make a Space**, or adds something on the project's page). A chat
   whose project has no Space has no `space` tool.
3. An agent drafts, the person sends: nothing leaves the machine through a Space without the person's press, but an
   agent's press of a button that sends in a chat in Full access, which allows everything.
4. An agent proposes a routine or a watcher; only the person switches it on, resumes it, or turns Pause all off.
5. An agent never deletes a task, keeps an app, or sends a draft. It asks with `needs` (`ask`) for the person's press.
6. Agents operate an app through the `app` action, never by clicking its page.
7. `{"action":"guide","topic":…}` returns the tool's own guide on a topic: board, needs, dashboard, app, lanes,
   draft, routine, repro.

## Where it is

- The **Space** row at the top of the project's chats; the project menu's **Open its Space**; Ctrl+K *Go to the
  Space*. Apps, Routines and Watchers are rows under it; an app's address is `#/space/<project>/<app>`.
- **Spaces of your own** (*Work*, *Personal*): **+ New Space…** in the left bar; a folder of their own (Documents ›
  Filament Spaces › <name>), no project; **Include a project…** shows one in it.
- **Delete Space…** stops what runs by itself; **Bring back its Space** (or the toast's Undo) for 30 days.

## The board

- Columns: **Planned**, **Doing**, **Waits for you**, **Done this week**. Cards say the task, its line, which lane and
  chat have it, and how long. **New task…**; **Start a chat on this…** gives a task to the chat the first send makes.
- **Lanes**: a folder or worktree a chat works in (the main folder always counts): branch, leading chat and model,
  what it does, git state. **New lane…** opens the Start on a new worktree. **Overlaps** shows two lanes changing one
  file, with **Compare…** and a merge order; Filament merges nothing.
- Open **Folders and worktrees…** › **Project repositories and recovery…** for checkout progress and
  per-repository failures. **Project repositories…** edits the saved list. **Archive** requires clean,
  idle copies and keeps their branches. **Restore** checks the saved paths and commits. **Retry recovery**
  resumes interrupted cleanup or rolls back an interrupted apply without overwriting later edits.
  In a coordinated chat, the Space tool's `lanes` action shows only that chat's checkouts and Git changes.
- For pull requests across repositories, set `repository` in `lanes` to the column with the saved ID
  (`members[].id` from `GET /api/git/repositories?cwd=…`). **Changes** shows the first saved row per repository and
  branch. Opening it doesn't start a dashboard command. Leave the column unset for ordinary branch lanes.
- Cards also come from a kept dashboard's feeds and **Pull from…** (Linear, GitHub, Jira); the person moves pulled
  cards.

## The `space` tool

| Action | Fields |
| --- | --- |
| `read` | the board, dashboards, drafts, routines, the newest log lines; `since: "YYYY-MM-DD HH:MM"` |
| `add` | `title`, `line`; `to: "doing"` or `"waits"` makes it the agent's own |
| `take` | `id`: the agent's own, in Doing (say so in the log if it was another chat's) |
| `move` | `id` with `to`, `line`, `parked` |
| `log` | `text`, optional `task` |
| `needs` | none: the rows; `{id, done: "what you did, in a line"}`; `{id, discard: true}`; `{ask: "keep"\|"on"\|"resume"\|"tell", why}` asks the person's press |
| `dashboard`, `app` | list, or `name` with `read`, `pause` (a line on why), `press`/`do` with `args`, `stop`, `log`, `tool` |
| `lanes` | the lanes, each chat's id, the overlaps |
| `draft` | `title`, `connection`, `tool`, `args` (with `"{words}"`), `words`, `where`, `id` to rewrite one |
| `routine` | propose or change a routine or watcher (below); `{id, pause: "why"}`, `{id, run: true}`, `{pauseAll: "why"}` |
| `repro` | a reproduction's result: `reproduced` with `test` and `run`, or `tried` and `questions` |

`read`, `add`, `take`, `move` and `log` take their fields at the top; the guided actions take theirs in `with`
(`{"action":"needs","with":{"id":"n7","done":"…"}}`). A call made wrong is refused with the right one.

Every chat of a project with a Space gets the tool (coding agents over MCP), unless the Start's Tools card switches
**Space** off (`loop.tools`, `{"space": false}`).

## What happened

Filament's own lines as chats end turns, worktrees made or removed, branches merged, agents' lines and the person's
notes, newest first. **Add a note…**; the **⋯** holds **Tell the chats…** (the person ticks chats; each gets one
message), one lane's lines, **Copy this week**. **Where you left off** sits at its top. News from the same
repository's Space on another machine comes in marked *another machine*.

## Apps and dashboards

- **Add to this Space…** › **New app…** (starters: Pipeline, Team pulse, Reader, Numbers; in a Space of your own,
  To-do list, Habits, Reader, A small game) fills the Start; the agent publishes with the artifact tool, and the app
  arrives as a draft. **Import app…** takes a .zip into `.filament/apps/<name>/`.
- **Keep…** lists every command, folder, interval, watch, button, tool, secret and hook the app would use; **Keep**
  lets it run. A changed script does not run until kept again. An agent's press of a button that sends asks in Edit and
  Ask, unless the person switches on **Agents may press … without asking you**; Full access presses it.
- The page's **⋯**: Pause/Resume, What it may do, **Show on Home**, Change with an agent…, Open in Artifacts, Remove
  from this Space (**Put back** brings it back). **Back to v<N>** republishes the version before.
- **Keep** also approves the bytes of the scripts its commands run and the code beside them: a script changed since is
  not run (its source says so) until the person keeps the app again.
- **Secrets**: an app names a token in its `app.json` (`"secrets": {"GITHUB_TOKEN": "what it is for"}`), never its value.
  The Keep sheet lists them under **Gets your secrets**; the app's ⋯ › **Secrets…** is where the person types each
  (**Save**, **Replace**, **Forget**). Sealed on this computer, handed to its commands by name, hidden everywhere
  (`[GITHUB_TOKEN hidden]`); an agent is told only which are set. Never ask for a value in the chat: an agent asks
  with `secret` (`for: "app"`, `id` the app, `name` the secret, `why`), a card no model sees, sealed as **Secrets…**
  seals it.
- **Hooks**: `"hooks": {"pushes": "…"}` lets this computer POST records to the app (a git hook, a script). Once kept,
  **What it may do** gives each its address `http://127.0.0.1:<port>/hook/<app>/<token>` with **Copy** and **New
  address**; only this computer may post, the newest 500 records kept; nothing runs for a POST.
- An app's tools: `{"action":"app","name":…,"tools":true}` lists them; `"tool"` and `"args"` run one. One that reads
  runs in any mode, one that writes is judged as its command, one that sends asks but in Full access.

## Space settings and connectors

- The chip under the Space's name, or its ⋯ › **Space settings…**: the model its agents run on by themselves (a
  routine's run, an app's ask in the background) with its effort, and **When an app asks an agent** (*Ask me first: run
  it here, or open a chat*, *Run it at once, in the background*, *Open a chat with its words*). Settings › **Space**
  sets every Space's default, lists **Spaces with their own** with **Use these**, and holds **Pause all**. From a
  shell: `filament space settings [--project <folder>]`, `filament space set model|effort|asks <value> [--project
  <folder>]` (`--unset` takes one away); a model naming a coding agent's mode, and `asks run`, are the person's press
  while the desktop app runs.
- A routine's own model is the person's choice on its sheet; asked for it, `filament space routine <id> model <name>
  [--effort <level>] --project <folder>` sets it (`--unset`: the Space's), and `filament space routines --project
  <folder>` lists each with the model it runs on.
- The Space's **Connectors…**: this project's connectors with what in the Space uses each, **Add connector**, **Test
  now**, **Sign in**. A server's ⋯ › **Details…** › **Sign in with another account…** keeps a second account (*work*);
  its **Settings for ▾** picks the account for all chats, a Space or this project from the next message, **Reset**
  putting it back; **Sign out…** beside an account signs out of that one. Skill **filament-connectors** for connectors.
- **Pull from…** (the Tasks head): Linear, GitHub or Jira issues on the board through a connector's read-only tool.
  **Read once** shows what it found, each state with its column; **Moves back** names the tool a move calls (Linear and
  GitHub filled). Its chip's menu: **Read again**, **Moves go back without asking**, **Change this pull…**, **Take it
  off the board**. Six pulls a board. Cards, the agent's board read and `filament space issues --project <folder>`
  show the last reported status. **Here only** means the board column changed locally. **Sent** marks a change
  requested since the last successful read. The next successful read decides the status. If the last read failed,
  the old status can still show. **Status unavailable** means the service supplied no state.

## Drafts, Needs you and Home

- A draft must name a connection the project's chats have, switched on. Its row: *Draft · …* with **Review & send…**
  (From, In, the message it answers, editable words) and **Discard**. **Send** calls the tool with exactly the
  person's words.
- **Needs you** (in the Space): chats that ask, dashboards' rows, an agent's ask, drafts, failed routine runs and the
  problems they report, held guidance. **Not now ▾**, **✓**, **Bring back**.
- **Home**: once a Space keeps a dashboard or a row. Tabs **Today**, **Routines**, **Watchers**; sections Needs you,
  At a glance, Working. Only a draft's Send and held guidance's Send it send anything.

## Routines

- Work an agent does by itself at a time the person switched on: each run is a new chat, reading only unless
  `writes` (then a worktree of its own). A run starts no thread, and a server's question mid-call waits in Needs you.
  In a routine's or a watcher's run, an MCP call silent for 15 minutes is ended unless the server's sheet sets its own
  limit.
- Proposed with `{"action":"routine","with":{"title","when","text","writes?","acts?"}}`. `when`: "weekdays 09:00",
  "daily 18:30", "mon,thu 08:00", "every 2h" (between every 15 minutes and once a day). `acts` names tools it may use
  (never one that sends to people). At most 40 routines and watchers a Space.
- The person's **Switch on…**; a change by its chat switches it off again. **Runs on** picks its model (the Space's
  model first). Rows: *now: running…*, *last: …*, **Fix…**; ⋯ Run now, What it does, Ask for a change…, Open its last
  run, Remove.
- **Upkeep**: a failed run turns its row red with **Fix…** and is a row in Needs you; its next time is not moved. A
  run's agent reports a problem the person must deal with (a missing file, a credential that fails) with
  `{"action":"needs","with":{"problem":"…"}}`: its routine's row in Needs you says *needs you:* and its words at once,
  and stays however the run ends, until a later run ends well with nothing to report. Only a run's chat may. A time
  that comes while the last run still runs is skipped and said; one missed while Filament was off runs once at the start
  if it is today's. In an archived project a time is skipped (*skipped: its project was archived*). Resume makes up
  nothing.
- **Add to this Space… › Routine…** or **What do you look after…** (Reviews and checks, Messages, Releases, On call,
  Upkeep, Reporting) start one. **Pause every Space** holds everything that starts by itself; Resume makes up nothing.

## Watchers

A routine woken by what happens (`trigger` in place of `when`); a fixed filter decides, no model. What it hears:

- `turn` (a chat's turns that change files), `task` (a graph task done or blocked), `ask` (a question waiting N
  minutes), `shell` (a failed command), `subagent` (a report), `commit` (a new commit on a branch), `connection` (a
  read-only tool says something new, every N minutes), `file` (files matching a glob appear or change), `webhook` (a
  program posts to its address, this computer and its tailnet only), `script` (a command of the person's prints a
  line).
- `wakes`: `"new"` (a new chat each time, the default), `"chat"` (the proposing chat: reading only, or with
  `writes: true` working as that chat works, in its folder with its permissions and model), `"you"` (the
  person, in Needs you). `guides: true` lets it guide the chat it watches (`{"guidance": "…"}`; three a message at
  most). At most 12 wake-ups an hour.
- **A `script` watcher** runs a command of the project kept running while it is on, **as the person**, outside any
  agent's permission mode; each line it prints is an event (text, or `{"summary","id","body"}`). **Switch on approves**
  the files it runs by their content: once one changes, Filament switches the watcher off (*Proposed* again, a row in
  Needs you) and **Switch on…** shows what it runs now. It may be handed up to 8 of the project's app secrets, by name.
  Name the script itself in the command (`node scripts/mentions.mjs`), or only the command is approved.
- **Paused by Filament**: a kept-running program that ends five times in a row within a minute, or a watcher whose chat
  cannot be woken (gone, archived, another client's, a coding agent that asks nothing before it acts). Resuming it is
  the person's.
- The Watchers page: each row's WATCHES / WAKES / TELLS / MAY and a switch. **Watch this chat…** in a chat's menu
  starts nothing by itself: it puts a request to propose a supervisor in the box; sent, the chat's agent proposes the
  watcher, and it runs once the person switches it on. A watched chat says *Watched by …* with **Pause**.

## Reproduce it

**Reproduce…** on a find, a failed check, a dashboard card or an unowned task fills the Start (nothing sent): a new
lane `repro/<words>`, addressed to `@builder`, "reproduce it with a failing test; don't fix it". The builder answers
with `repro`: **Fix it…** and **Open the lane**, or a drafted reply and **Copy the questions**.

## Common questions

- **"Why does my agent have no `space` tool?"**: no Space yet, the Tools card's Space is off, or the agent started by
  itself.
- **"Will Filament send my reply?"**: never by itself; only **Send**.
- **"Can GitHub post to a watcher?"**: no, its address answers this computer and its tailnet; use a connection's
  tool or a local poller.
- **"Get a removed app or routine back"**: Add to this Space… › **Put back**.
- **"My app needs a GitHub token"**: name it under `secrets` in `app.json`; the person types it in the app's ⋯ ›
  **Secrets…** after **Keep**, or on the card the agent's `secret` puts up.
- **"Use my work account in this project"**: the Space's **Connectors…** › the server's ⋯ › **Sign in with another
  account…**, then **Use work** for this project.
- **"My watcher switched itself off"**: its script changed; **Switch on…** shows what it runs now.
