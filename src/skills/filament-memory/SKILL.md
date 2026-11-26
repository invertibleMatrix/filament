---
name: filament-memory
description: Filament's long-term memory — what it keeps (the archive, claims by workspace, rules, procedures, open threads, the dossier and pages), how it briefs an agent, its tools and the rules for using them, the person's controls (on and off, per chat, per project, its model, Library › Memory, @mem), and what it costs. Load it when the person asks what Filament remembers, why it did or did not recall something, how to correct or forget a memory, or how to turn memory off.
---

# Filament's long-term memory

## In six lines

1. Every conversation is archived word for word (encrypted, `archive.db`); memory learns claims from it with its own
   model at boundaries (a compaction, 30 minutes idle, or on request).
2. Each request gets a **briefing** (the person's rules first, then facts, the project's items, past sessions) and a
   short per-message block; memories whose file is gone are held back.
3. A memory is a lead, not the truth: check it against the files and git before acting on it.
4. Remember only what a later session could not re-read: the person's rules, corrections and decisions with their
   reason, and pitfalls. Use their exact words (`quote`) only for what they said.
5. Correct what changed (`filament_memory_correct`), forget what was never true, close a finished open thread.
6. Memory on or off is the person's choice: Settings › Experimental › **Use memory**, or `filament memory on|off`.

## What it keeps

- Kinds: **fact**, **rule**, **preference**, **decision**, **procedure** ("How to <goal>: 1. … 2. …"), **open
  thread** (unfinished work), **pitfall**. Each says how it is known: *user said*, *user's words*, *user corrected*,
  *inferred*, *assistant noted*, *a sub-agent found*. Nothing is filed by matching words.
- Claims belong to a workspace: **Everywhere**, or a project.
- The **curator** passes over a project once memory learned something there since its last pass, at most every 6
  hours (`memory.curator.everyHours`, the fewest hours between passes), or on `@mem curate`: merges, checks files, retires stale items, writes
  the project's **dossier** and topic **pages** (`page:<name>`), and asks questions (Library › Memory › Questions,
  `@mem inbox`). Each pass is undone with `@mem undo r<n>`.
- Pitfalls, open threads and procedures ride on the result of the tool call they concern.
- The engine (local embeddings) installs offline into the data folder (about 650 MB); until it is ready, recall
  matches words only.

## The agent's tools

| Tool | What it does |
| --- | --- |
| `filament_memory_search` | memory across projects and sessions: facts, rules, procedures, past turns |
| `filament_memory_sessions` | past sessions by words the person typed |
| `filament_memory_load` | a session's record (`chat`, `summary`, `full`, `compact`, `lineage`, `page`) |
| `filament_memory_grep` | where words were said in a session |
| `filament_memory_remember` | store something new and durable (`kind`, `text`, `quote`) |
| `filament_memory_correct` | replace a memory that changed or was wrong |
| `filament_memory_forget` | retire one that was never true |
| `filament_memory_close` | close an open thread whose work is done |
| `filament_memory_confirm` | mark one that proved right |
| `filament_recall` | this chat's own archived turns or results (not memory; there even when memory is off) |

- `quote` must be the person's exact words from this chat (8 characters or more) to file a memory as theirs.
- A tagged past chat (`[title](chat:<id>)`) is loaded only when the work needs it; never load a past session on your
  own to pick up its work.
- Coding agents get the same tools over Filament's MCP server. An outside agent can use `/mcp/memory`
  with the inbound key (`claude mcp add --scope user --transport http filament-memory
  http://127.0.0.1:20300/mcp/memory --header "Authorization: Bearer <your inbound key>"`; Settings › Connect other
  apps has the line ready to copy).

## The person's controls

- **On or off, everywhere**: Settings › Experimental › **Use memory**, or `filament memory on|off` (`memory.enabled`).
  Off, chats are still archived. Settings › Memory has no off switch.
- **One chat**: `@mem off` / `@mem on`. **One project**: Settings › Memory with the project picked › **Leave this
  project out of memory** (`memory.capture.excludeFolders`). **One client**: `memory.capture.excludeClients`, or the
  header `x-filament-memory: off`.
- **Its model**: Settings › Memory › **Model** (with its effort), or `filament memory model <name|auto|off>`
  (`memory.models.summarizer`). Unset, it uses each chat's compaction model, else the chat's own.
- **Library › Memory**: **Memories** (Confirm, Correct, Retire, Restore, History), **Dossier** (Rewrite now),
  **Questions**, **Models**; **Add** (Rule, Preference, Decision, Fact, How to). A chat's memory widget opens it on the
  chat's folder. A memory's wand **Add to a skill…** puts its words into a skill made in Filament.
- `@mem` in a message: `status`, `recall` / `search`, `sessions`, `load`, `remember`, `rule`, `prefer`, `procedure`,
  `forget`, `confirm`, `correct <id> <text>`, `history`, `curate`, `inbox`, `accept` / `reject`, `undo`, `off` /
  `on`, `new`.
- A chat line "Memory briefed the agent: …" says what it was told, with **Add to next message**.
- Backups: Settings › Memory (`memory.backups.*`); a restore is the console's Memory › Settings › Backups. Imports:
  Settings › Import (**Memory reads what is imported** is off at first).

## Common questions

- **"Forget X"**: `@mem forget <id>` or **Retire**; kept as history, restorable.
- **"That's wrong"**: **Correct** (or `filament_memory_correct`); sessions that saw the old one are told once.
- **"Why didn't it recall?"**: memory is off, the chat or project is left out, the engine is still installing, or the
  file the memory names changed.
- **"What does it cost?"**: only memory's model calls at learning boundaries; Traffic shows them as `memory ·
  Learning`, counted apart from chats.
