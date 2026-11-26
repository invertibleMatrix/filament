---
name: filament-chats
description: Filament's harness, its chat app — the left bar (Now, Pinned, Projects, the Library), starting a chat (the Start, Works in, worktrees, who runs it), the permission modes and their asks, the composer and every chat command, where a chat works (Changes, Outputs, moving to a worktree, rewind), and the context window and compaction. Load it when the person asks how to start, steer, undo or tidy a chat, why the agent asks or does not ask, what a command does, or how earlier turns are kept.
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
  Rows only open things: nothing in the bar answers or sends.
- **Pinned**, then **Projects** (the **+** adds one; the filter groups by project or time: *Now on top*, *Show
  archived*, *Rounds and agents*). A chat's marks: a spinner (working), blue (finished since you looked), red (its
  last turn failed), orange (waits for you).
- A chat's right-click: Pin, Rename, Archive, Mark as unread, Copy path, Copy session ID, Fork, Load into a new chat,
  Delete.
- **The Library** at the foot: **Agents and teams**, **Skills**, **Memory**, **Plugins & Connectors**, **Artifacts**.
- Keys: **Ctrl+K** searches chats and actions and changes the open chat in words (`ask`, `max`, `sonnet`, `mem off`,
  `1m`); **Ctrl+F** finds in the chat; **Ctrl+O** opens a folder; **Ctrl+B** hides the bar.

## Starting a chat: the Start

- With no folder (*Work outside a project*), a chat lives in **Everything**, Filament's own folder. A folder outside
  `agentLoop.roots` is refused.
- After a folder: three questions, the first request, then the cards. A change is held for this chat (a blue dot,
  **↺**) and nothing runs until Send.
  - **Who runs it**: *The agent itself* or *A lead and its team* (teams: Experimental).
  - **Works in**: *This folder*, *Another worktree*, *A new worktree* (named from the message, `filament-<name>`
    beside the folder, made at send from the last commit; uncommitted files stay where they are; the worktree
    template `worktree.copy` copies ignored things like `.env` or `node_modules`).
  - **Starts from**: your defaults.
- The cards: **Memory**, **Tools** (the mode, each tool, connectors), **Sub-agents**, **Skills**, **Compaction**,
  **Instructions** (**Also tell it…** writes `instructions.session`).
- The engine: Filament's own loop on an API model, or a coding agent (Claude Code, Codex, Cursor, Antigravity, Qoder),
  which builds its own context. The mode, memory, skills, MCP servers and Filament's tools reach both.
- The model and effort chips sit in the composer (effort `low` … `max`, or the model's default; **Auto**).

## Permission modes and asks

- In every mode, commands that only read run unasked (`ls`, `grep`, `git status/log/diff`…); a `$` variable makes a
  command ask; writes inside `.git` ask even in Edit automatically and Full access; `privacy.bashDeny` patterns are
  refused always.
- Edit automatically edits in its folder and runs read-only commands; it asks before other commands and before writing
  outside its folder. Ask before changes asks before every edit and command. Full access asks nothing but a write
  inside `.git`, a command a rule of yours sets to ask or review, and the risky commands **Second look** reviews
  (`loop.secondLook`); a coding agent whose ask offers only an allow-always asks in every mode.
- The ask card: **Allow**, **Always allow in this project**, **Deny** (with a reason the model reads). The shield
  chip's menu lists the rules in force, each with **Forget**.
- Settings › Permissions › **New chats start in** writes your defaults' `loop.permissions`, over the config's
  `agentLoop.permissions`. While the desktop app runs, Full access from a shell is refused: it needs the person's press.
- While a team that only reads is in charge, the chip reads Read-only whatever the chat's mode.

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
- `/team`, `/team <name>`, `/team off` (Experimental › Teams); `/graph`, `/plan [words]`, `/flow <words>`.
- `/steer-fork <message>` weighs a message in a fork of the running turn (Filament's loop only).
- `/craft <words>` opens the skill crafter; `/rewind`; `/welcome` (the tour).
- Room: `/compact [what to keep]` (and `/clear` in a coding agent's chat), `/autofit [30-95|status]`, `/compaction`.
- A coding agent's chat: `/sessions`, `/resume <id or words>`, `/new`, `/commands` (the agent's own, which pass
  through), `/autocompact`.
- Model-name suffixes: `-low` … `-max`, `-fast`, `@plan` / `@ask` (a coding agent's own mode), `#<session id>`.
  Any other `/…` goes to the model as text.

## Where a chat works

- The header reads *folder › chat*; **Open in** offers editors, the file manager, Copy path.
- The branch chip under the box (`⑂ main ↑2 ↓1`, `+N −N`) opens **Changes**; its card has **Open Changes** and **Move
  to a worktree…**.
- **Changes**: uncommitted files by the agent that wrote them, then other changes; sub-agents' copies with **Apply**;
  other chats' worktrees. **Outputs**: files agents wrote that git does not show.
- **Move to a worktree…** takes the uncommitted files this chat's agents changed into a new worktree and resets them
  in the old folder; **Move back** until a turn runs there.
- A project's folders: the Space's **⋯** › **Folders and worktrees…** (or the project's menu); **Remove worktree…**
  only where nothing would be lost; Filament's own footprint and **Clean up…** at its foot.

## Context and compaction

- The context ring shows the window by part. **Your line** (`context.compaction.thresholdPercent`, 85 by default);
  **Then**: ask or just do it (`context.compaction.mode`); **The way**: a summary or a fold
  (`context.compaction.method`); **Summaries written by** (`context.compaction.writer`, `context.compaction.model`);
  tool results kept or a line (`context.results`). Settings › Context for every new chat; the ring's **How earlier
  turns are kept** for this chat. **Change…** sets a model's window for every chat on it.
- Past the line, the message waits: *Make room before this message?* — same model, side model, instant fold, or the
  agent's own way; **Compact and send** or **Not now**.
- After a compaction: a row "turns 1–4 compacted · 380k → 41k" with **Show summary** and **Undo** until the next send.
- Sub-agents compact on their own at 85% of their window. Switching a coding agent's account or model asks first:
  the card lists the forms the new session can carry the turns in and, where a summary would leave the chat smaller,
  **Summary by** the model that answered last, and **Summary by** the side model (`context.compaction.model`, else
  memory's), written from Filament's copy, which works even when the account left behind has reached its limit.
- Two windows on one chat: the first writes, the other follows until it types.

## Common questions

- **"It keeps asking me"**: the chat's mode (the chip), **Always allow in this project**, or New chats start in.
- **"My message didn't send"**: it is past the line; answer the card.
- **"Where are the edits?"**: Changes, or Outputs for files outside git. Filament never commits.
- **"I want this off main"**: **Move to a worktree…**, or Works in › A new worktree at the start.
- **"Go back"**: `/rewind`, or Esc twice in an empty box.
