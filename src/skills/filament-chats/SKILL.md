---
name: filament-chats
description: Load it when the person asks how to start, steer, stop, undo or archive a chat, why the agent asks, what a command does, or how earlier turns are kept. It covers Filament's harness, its chat app: the left bar (Now, Pinned, Projects, the Library), starting a chat (the Start, Works in, worktrees, who runs it), the permission modes and their asks, the composer and every chat command, a running turn (steer, veto, stop, the queue, switching its model or effort), archiving and tidying, where a chat works (Changes, Outputs, the panes, moving to a worktree, rewind), and the context window and compaction.
---

# Chats in Filament's harness

The harness is Filament's own chat app (`filament open` in a browser, or the desktop app's window). Filament owns
each conversation: its archive is the transcript, and every request is built from it under the chat's settings.

## In six lines

1. The permission modes, by their labels and ids: **Read-only** (`read-only`), **Edit automatically** (`edit`, the
   default), **Ask before changes** (`ask`), **Full access** (`auto`). "Plan" and "Full control" are not modes.
2. A chat's mode is its own: the shield chip by the model, Ctrl+K (`ask`…), or `/set loop.permissions <mode>`. New
   chats start in Settings › Permissions › **New chats start in**.
3. Filament only reads git: it never commits, stages, pushes or merges. Commits are the person's (or the agent's,
   when asked).
4. `/rewind` (or Esc twice in an empty box) goes back to before a message: files, conversation, or both.
5. A message past the chat's context line waits for room: the card offers the ways to make it.
6. Read the instruments before guessing: the context ring, `/status`, `/cost`.

## The left bar

- **New chat** at the top. **Now**: **Needs you** (asks, cards, errors, failed agents), **Working** (each running chat,
  its round, its agents), **Done** (the newest three, **Earlier**, **Clear**). Alt+N opens the first that needs you.
  Rows only open things: nothing in the bar answers or sends. A row wears its maker's mark on a tile in the maker's
  colour; each agent at work for the chat has its own small turning mark on a line under it. A chat and its threads
  are one group: its threads one step in under its row, the group under the highest of them, counted once; those
  finished and seen fold into one line after the rest (*12 finished*), which a press opens and folds. Now's head
  folds it (kept across reloads): folded, it says how many need you and every chat stays in its project with its mark.
  With nothing running or waiting it is one line ("Nothing running · 2 finished today").
- **Pinned**, then **Projects** (the **+** adds one; the filter groups by project or time: *Now on top*, *Show
  archived*, *Rounds and agents*). A chat's row leads with the mark of the maker whose model answered it (no known
  model: the chat glyph; a maker with no mark: its first letter in a frame; a Claude model: Claude's spark), each in
  the row's tone. A ring turns round it while a turn runs;
  one dot in its corner: waits for you (orange), its last turn failed (red), finished since you looked (blue, its name
  bold). **Pin** sits at the row's end under the pointer. A chat with threads is one row, its threads' marks and how
  many; its chevron or → on its row opens them, ← folds them (kept across reloads), one step in, their threads a second step, never deeper.
  Opened, those finished and seen (threads of threads too) fold into one line after the rest, *12 finished*: a press,
  its chevron, → or ← opens and folds it, kept across reloads, as in Now. At work, waiting, failed or not yet seen: a
  line of its own.
- Resting the pointer on a chat's row (Projects, Pinned or Now) half a second opens its card: the model and what ran
  it, the account that turn spent and its fullest window, where it works, who started it, what it does now, and what
  it ended with as memory summed it up. A folded project's head shows the marks of its chats that wait for you, then
  of those at work, three at most, then "+N".
- A chat's right-click: Pin, Rename, Archive, Mark as unread, Detach from its lead (a thread's), Copy path, Copy
  session ID, Fork, Load into a new chat, Delete.
- **The Library** at the foot: **Agents**, **Skills**, **Memory**, **Plugins & Connectors**, **Artifacts**,
  **Accounts & limits** (a small bar per coding agent account, filled to its fullest plan window, amber from 80%, red
  once spent; and how many accounts can run now of those on, *3/4*, amber only when every one that can is near its
  limit, red when none can). Its head folds it as Now's does.
- Keys: **Ctrl+K** searches chats and actions and changes the open chat in words (`ask`, `max`, `sonnet`, `mem off`,
  `1m`); **Ctrl+F** finds in the chat; **Ctrl+O** opens a folder; **Ctrl+B** hides the bar.

## Starting a chat: the Start

- With no folder (*Work outside a project*), a chat lives in **Everything**, Filament's own folder. A folder outside
  `agentLoop.roots` is refused.
- After a folder: two questions, the first request, then the cards. A change is held for this chat (a blue dot,
  **↺**) and nothing runs until Send.
  - **Works in**: *This folder*, *Another worktree*, *A new worktree* (named from the message, `filament-<name>`
    beside the folder, made at send from the last commit; uncommitted files stay where they are; the worktree
    template `worktree.copy` copies ignored things like `.env` or `node_modules`).
  - **Starts from**: your defaults.
- The cards: **Memory**, **Tools** (the mode, each tool, connectors), **Sub-agents**, **Skills**, **Compaction**,
  **Instructions** (**Also tell it…** writes `instructions.session`).
- The engine: Filament's own loop on an API model, or a coding agent (Claude Code, Codex, Cursor, Antigravity, Qoder,
  Grok Build; Qoder and Grok Build are off until **Connect** in Settings › Coding agents), which builds its own
  context. The mode, memory, skills, MCP servers and Filament's tools reach both.
- The model and effort chips sit in the composer (effort `low` … `max`, or the model's default; **Auto**). A new
  chat's effort follows your defaults' `model.effort` until one is picked.

## Permission modes and asks

- In every mode, commands that only read run unasked (`ls`, `grep`, `git status/log/diff`, `uname -sm`, `sw_vers`,
  `whoami`…; never `hostname <name>` or `date <time>`, which set them); a `$` variable makes a
  command ask; writes inside `.git` ask even in Edit automatically; `privacy.bashDeny` patterns are refused always.
- Edit automatically edits in its folder and runs read-only commands; it asks before other commands and before writing
  outside its folder. Ask before changes asks before every edit and command. Full access allows everything, Filament's
  own asks too (`.git` writes, deletes through a link, buttons that send, an agent's allow-always, then taken); only
  your ask or review rules and **Second look** (`loop.secondLook`, once on) still ask.
- The ask card: **Allow**, **Always allow in this project**, **Deny** (with a reason the model reads).
- A coding agent's question comes one at a time (**Back**, **Skip**), its choices on the number keys or the arrows; a
  choice with a preview (Claude Code's or Grok Build's mockup or code) shows it under them, as written, while focused or
  picked, and Grok Build is told the preview picked.
- Settings › Permissions › **New chats start in** writes your defaults' `loop.permissions`, over the config's
  `agentLoop.permissions`. While the desktop app runs, Full access from a shell is refused: it needs the person's press.
- While an orchestrator that only reads leads the chat (Bug Hunter), it reads only whatever the chat's mode; its
  mode chip says Read-only.
- Picking a mode while a question waits answers it: the action is judged again under the new mode. **Allow** given
  after the chat went Read-only is refused.
- The shield chip's menu lists **Remembered rules**: commands always allowed in this chat, then the project's, each in
  words with **Forget**. There is no rule form: rules are made where the agent asks.
- The rest of Settings › Permissions (each for all chats or a project): **Cards wait for your answer**
  (`loop.cardWait`: 10 minutes by default, six hours at most, or *Until I answer*; past it Filament says no once, in
  every mode, the agent goes on with the rest and says what it would have run, and the card reads *Not answered in 10
  min*; a question the agent asks waits for the person), **Learn from approvals**
  (`loop.learnedPermissions.enabled`; off, it asks every time), **Offered in Memory after**
  (`loop.learnedPermissions.afterApprovals`), **Folders it may also read** (`loop.addedFolders`, read without asking),
  **Second look before risky commands** (`loop.secondLook`: deploys, migrations, force pushes, DROP… ask in every mode,
  with the Reviewer's five lines on the card), **Commands it never runs** (`privacy.bashDeny`), **Text hidden from the
  model** (`privacy.redact`), **Check after each edit** (`loop.verify.afterEdits`). Skill **filament-settings**.

## While a turn runs

- **Enter** steers: a note the agent reads at its next step. **Ctrl+Enter** vetoes the current direction. The lit
  **Stop** stops the turn; one that does not stop within seconds offers **Force stop**. Esc never stops anything.
  Settings › General › **Send with** and **A message while the agent works** change both (with *Wait for the turn's
  end* a message joins the queue).
- The ⌄ beside Send: **Interrupt and send**, **Stop and compact** (Compact alone waits for the turn's end), **Weigh
  aside first** (`/steer-fork`; `loop.steerFork` for every message): a fork of the turn sorts a correction, a question
  or more work (more work becomes *proposed* tasks on the Plan). It works in Filament's loop, on Claude Code (a fork of
  its session) and on Codex (a fork of its thread); it is refused on other coding agents and where Filament's hooks
  cannot reach the agent.
- A message the agent has not read yet keeps **Edit** and **Delete** on its bubble. Pictures go into a running turn;
  other files, and a message no turn can take, wait in the **queue** over the box and go in order when the turn ends,
  in another chat too. The queue pauses after a stop, a failure or a question, and says why: **Continue** sends the
  next.
- In a coding agent's chat, Enter's message goes as that agent takes one: Claude Code queues it for its next step,
  Codex takes it into the running turn, Antigravity takes the turn over with it, Grok Build / Cursor takes it at its
  next step. Qoder and other ACP agents with no way into the turn take it at the end of Filament's next tool answer, read
  as the person's; where the turn ends first it goes as the next message, and one with pictures waits for the turn's
  end. Filament holds it until the agent's next tool call (with **Edit** and **Delete** until then); its bubble says
  how the agent has it.
- A command card has **Run in background**; the capsule's **Commands** lists each with **Stop**.
- **A model or effort picked while a turn runs** asks on a card over the box: **At its next step** (recommended) or
  **From its next turn** (unanswered: the next turn). Filament's loop, Codex, Claude Code and Grok Build / Cursor go on in
  the same turn on another of their models or levels; another engine or account ends the turn at its next step, and
  Filament starts the next there with the form chosen (what is sent meanwhile waits). A line marks the switch. On the
  loop, a level keeps the whole cache on Opus 5.5, Sonnet 5.5 and Fable 5.2 at Anthropic's API
  (`rules.effort.inPlaceModels`), in a turn or between turns. Shell: `filament set model.name <model> --chat <id> --now`. Each agent: skill
  **filament-coding-agents**.
- A turn runs until the model ends it, the person stops it, or a call fails: no round cap, no clock. **Retry** under a
  failed turn of Filament's own loop goes on from its last finished round, nothing sent or run twice; a coding agent's,
  or one the model declined (a refusal, failed with its reason), is sent again as its message.
- The rail at the frame's left edge (a chat of two turns or more): one dot per message of the person's, a preview on
  hover, a press scrolls there; twenty dots show at most, then it scrolls.

## Archiving

- Right-click a chat › **Archive**; Settings › General › **Auto-archive old chats** (after 3, 7, 14 or 30 days; only
  finished, unpinned chats with nothing unread); a project's menu › **Archive project**.
- An archived chat takes no turn Filament starts by itself: a command's end, a report, a letter, a come-back, a
  check-in and a goal's next round wait for its next turn. An archived project runs no routine or watcher.
- **Unarchive**: Settings › **Archived chats**, or the chat's right-click once the left bar's filter has *Show
  archived* on. Writing in an archived chat brings it back too.
- A chat whose agent started threads asks first: **Archive all** (it and every thread under it) or **Only this chat**,
  which leaves them under the nearest chat above that is not archived. Their worktrees, and what comes back with the
  chat: skill **filament-threads**.
- From a terminal: `filament chats archive <id>` is Only this chat and says how many threads stay, `--threads` Archive
  all; `filament chats unarchive <id>` names the threads back and each folder git did not make again
  (`foldersNotMade` in `--json`), `filament chats detach <id>` detaches a thread.
  `filament threads <chat>` lists a chat's threads and its lead; threads whole: skill **filament-threads**.

## The composer and its commands

- Tags in the box: `@file` (fuzzy), `@file#L10-40`, `@#symbol` (through a language server), a past chat by `@`/`#`
  (`[title](chat:<id>)`), `$skill`.
- `/status` (where the model goes, spend, health; in an agent chat its agent, model, mode, effort and context),
  `/cost`, `/help`.
- `/goal <text>` sizes a goal and proposes a slice; `/goal accept`, `go`, `hold`, `slice <text>`, `status`, `done`.
  It drives round by round until the agent ends `[goal: done]` or `[goal: blocked: …]`, or Stop, hold, the person's
  message, 20 rounds or 2 hours.
- `/subagent <task>` (`model=`, `may=`, `start=ask|job|review|catchup`, `as=<tag>`…), `/subagent list|stop|apply <id>`;
  `/btw <question>` asks a reviewer aside (the main agent never sees it).
- `/set <path> <value>`, `/unset <path>`, `/settings [all|prefix]`: this chat's own layer.
- `/set model.meta <orchestrator>`, `/unset model.meta` (skill **filament-orchestrators**); `/graph`, `/plan [words]`,
  `/flow <words>`.
- `/steer-fork <message>`: **Weigh aside first**, above.
- `/craft <words>` opens the skill crafter; `/rewind`; `/welcome` (the tour).
- Room: `/compact [what to keep]` (and `/clear` in a coding agent's chat), `/autofit [30-95|status]`, `/compaction`.
- A coding agent's chat: `/sessions`, `/resume <id or words>`, `/new`, `/commands` (the agent's own, which pass
  through), `/autocompact`.
- Model-name suffixes: `-low` … `-max`, `-fast`, `@plan` / `@ask` (a coding agent's own mode), `#<session id>`.
  Any other `/…` goes to the model as text.

## Where a chat works

- Hover *folder* for its path. **Open in** lists editors, the file manager and Copy path.
- The branch chip under the box (`⑂ main ↑2 ↓1`, `+N −N`) opens **Changes**; its card has **Open Changes** and **Move
  to a worktree…**.
- **Changes**: uncommitted files by the agent that wrote them, then other changes; sub-agents' copies with **Apply**;
  other chats' worktrees. **Outputs**: files agents wrote that git does not show.
- **Move to a worktree…** takes the uncommitted files this chat's agents changed into a new worktree and resets them
  in the old folder; **Move back** until a turn runs there.
- A project's folders: the Space's **⋯** › **Folders and worktrees…** (or the project's menu); **Remove worktree…**
  only where nothing would be lost; Filament's own footprint and **Clean up…** at its foot.
- **The panes** beside the conversation: Changes, Outputs, Files, Terminal, Run (*Rounds*, *Calls*, *For
  developers*), Next request (what the next message sends), and an agent's thread (**Open beside**). The header's
  **Changes** and **Terminal** buttons, the rest in **⋯** with **Layout** (**Grid as they open**, **One column**, **Tabs
  in one pane**; **Beside**, **Over the chat**, **Auto**) and **Hide panes**. A tile's **⋯**: move, close, **Pop out**,
  and in the desktop app **In a window of its own**. Each chat keeps its own panes.
- **Threads**: a button of its own while the chat has threads (never in ⋯), an orange dot while one needs you. Its pane
  has a card per thread, Needs you, then Working, then Done: model · runner, branch (*merged*), state, a permission's
  **Allow once** / **Deny** or its last letter, its agents, **Open**, and **Archive** on a done one with nothing to merge
  (as archiving does: one with threads of its own asks first). The header's chip after the tabs (*Thread of …* · *2
  threads*, as the pane counts) opens the starter or a thread, archived ones under *Archived*; its menu ends with **Show
  in the Threads pane**.
- Keys: Ctrl+Alt+B shows or hides the panes, Ctrl+Shift+D Changes, Ctrl+J the Terminal, Ctrl+Alt+F floats or docks
  them, F6 moves between the parts, Alt+W closes the pane you are in.

## Context and compaction

- The context ring shows the window by part. **Your line** (`context.compaction.thresholdPercent`, 85 by default);
  **Then**: ask or just do it (`context.compaction.mode`); **The way**: a summary or a fold
  (`context.compaction.method`); **Summaries written by** (`context.compaction.writer`, `context.compaction.model`);
  tool results kept or a line (`context.results`). Settings › Context for every new chat; the ring's **How earlier
  turns are kept** for this chat. **Change…** sets a model's window for every chat on it.
- Settings › Experimental **Ask before compacting**/**a handoff**, off by default: Filament takes each card's
  Recommended.
- Past the line, the message waits: *Make room before this message?*, with same model, side model, instant fold, or
  the agent's own way; **Compact and send** or **Not now**.
- **Back after a break** (`context.compaction.resumeQuestion`): a message once the cache went cold (five minutes or an
  hour, by its route) reads the whole chat again at full price, so the card asks first; *Send as it is* stops it.
- **After an update** (`context.compaction.changeQuestion`): once what the chat sends ahead of its history changed
  (Filament updated, a connector, a tool, a skill, the web or the browser switched), the card asks *Update the session
  before this message?*; **Just send from now on** stops it. In a coding agent's chat a switch that opens its session
  again (a tool, the browser, memory's tools, the skill tool) asks too. After a restart, the turn that goes on with
  the cut one answers it itself: an Instant fold and a fresh agent session, else Send as it is; the next asks nothing.
- **Compact now…** on the ring, or `/compaction`, brings the card up by hand.
- After a compaction: a row "turns 1–4 compacted · 380k → 41k" with **Show summary** and **Undo** until the next send.
- Sub-agents compact on their own at 85% of their window. Switching a coding agent's account or model asks first:
  the card lists the forms the new session can carry the turns in and, where a summary leaves the chat smaller,
  **Summary by** the model that answered last or the side model (`context.compaction.model`, else memory's), from
  Filament's copy, even when the account left behind has reached its limit.
- Two windows on one chat: the first writes, the other follows until you type, send or press anything there — every
  press stays offered in it and takes the chat over. A view-only device's page offers none that acts on the chat.

## Common questions

- **"It keeps asking me"**: the chat's mode (the chip), **Always allow in this project**, or New chats start in.
- **"My message didn't send"**: it is past the line; answer the card.
- **"Where are the edits?"**: Changes, or Outputs for files outside git. Filament never commits.
- **"I want this off main"**: **Move to a worktree…**, or Works in › A new worktree at the start.
- **"Go back"**: `/rewind`, or Esc twice in an empty box.
- **"Stop it now"**: **Stop**, then **Force stop** if it holds; Esc stops nothing.
- **"My message is stuck over the box"**: the queue paused (a stop, a failure, a question): **Continue**.
- **"Where did my old chat go?"**: archived (Settings › Archived chats, **Unarchive**).
