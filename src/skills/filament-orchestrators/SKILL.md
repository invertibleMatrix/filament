---
name: filament-orchestrators
description: Load it when the person asks about orchestrators or teams, wants one made, changed or handed on as a pack, or a thread or flow led by one. It covers orchestrators in Filament, a chat or thread run as one that plans, hands work to worker sub-agents and checks what they bring: the two that ship (Orchestrator, Bug Hunter), picking one in the model picker's Orchestrators tab, its backing model and effort switched mid-chat or mid-turn, what its workers run on, read-only orchestrators and parallel workers, making or editing one step by step in Library › Agents, a thread or a flow box led by one, what a team of agents becomes as a folder Filament starts with (a pack), on a server or another computer, and what became of Teams.
---

# Orchestrators

## In seven lines

1. An **orchestrator** is a card with words of its own (how it leads) that runs on a real model or coding agent, its
   **backing model**. It plans, hands work to **workers** (sub-agents it launches with the `agent` tool), and checks
   what they bring before it applies it.
2. Two ship: **Orchestrator** (changes files through its workers, parallel workers on) and **Bug Hunter** (finds bugs
   and checks claims, fixes nothing by itself; reads only where another agent starts it).
3. A chat picks one in the model picker's **Orchestrators** tab; the chip then reads *Orchestrator · Backing*. The
   setting is `model.meta`.
4. Picking a plain model while one leads switches only its backing model; **Standard agent** in the picker leaves it.
   Either may happen mid-chat or mid-turn, as when a model's limits run out.
5. Its words reach the agent in a standing block of Filament's context, never in its system prompt: picking or
   leaving one keeps the provider's cache, and takes effect from the chat's next turn. Its card's **Replace Filament's
   default instructions** (off; `filament library agents edit <tag> --own-prompt on`; every card that says neither:
   `filament settings set experimental.cardPrompt true`) puts them in the system prompt instead,
   in place of Filament's own role and manners: for a chat that should be that agent and no coding agent. Each change of
   agent, or of its words, then costs one message without the cache. Claude Code and Codex keep their own prompt.
6. A thread (`as` on the `thread` tool) or a workflow's box can be led by one.
7. Never one inside another: an orchestrator is never a worker, a backing model or a `@` tag.

## Pick one, switch it, leave it

- **The model picker** (the chip under the box): its **Orchestrators** tab lists the shipped ones and the person's; a
  search finds one by its name, or by its backing or worker models. The model pickers of Settings and the Library
  never list them. Its **Custom** tab, beside it, runs the chat as a worker agent instead, in the chat's mode (skill
  **filament-agents**); the same `model.meta` holds either, one at a time.
- **While one leads**, the picker's banner shows its name and says
  *Picking a model below switches only the backing model*; **Workers…** opens this chat's worker models (the Agents
  tab's gear, **Who runs on what**), and **Standard agent** leaves the orchestrator on the same backing model.
- **Its backing model**: the chat's own model where the chat picked one; else the first of the orchestrator's
  **Backing model** list that can run now; with none listed, the chat's model. Its effort is the card's for that model, unless the chat set its own.
  Picked in the model picker, one whose **Backing model** list names models takes the chat onto that list (the chat's
  own model and, where the card names efforts, its effort let go); a plain model picked after it is the chat's own again.
- **Mid-turn**: a model or effort picked while a turn runs switches as any switch does (skill **filament-chats**): on
  the same engine at its next step, else the turn ends there and its next turn starts on the new one.
- **From the box**: `/set model.meta bughunter`, `/unset model.meta`. **From a shell**: `filament set model.meta
  orchestrator --chat <id>`, and `--unset` for its own agent again; while the desktop app runs, either is the person's
  press.
- **Refused**: a tag no card holds (a worker card's tag runs the chat as a Custom agent).
- A chat whose orchestrator was deleted reads *<tag> (not in Library)*, until it picks another or **Standard agent**.

## What it does in a turn

- Its block says its name and **Good for**, what holds it (only where another agent started it), that it may run
  file-editing workers side by side (parallel on), the worker agents it may ask by itself, then **How it thinks**,
  then its **Skills**: each **In full** whole, each **On demand** named, to load with the skill tool when the work
  needs it. The block goes at the turn's top, never in the system prompt, so picking or switching an orchestrator on
  the same model keeps the chat's prompt cache. A compaction that takes the block says it again right after, in the
  same turn, on Filament's loop and on a coding agent whose compaction Filament sees (else with its next message). The
  shipped words: plan on the task graph, give each worker a whole
  brief, run independent work in parallel, read each diff and real command output before `apply_changes`.
- **Skills are each card's own**: the orchestrator's go with it; each worker it launches carries its own card's skills,
  not the orchestrator's (attach those on the worker's card).
- **What it may do**: in a chat the person gives it, the chat's permission mode alone decides and it has every tool.
  Its card's **Permissions** and **Its tools** hold where another agent starts it (a thread's `as`, a workflow's box):
  there one that reads only (Bug Hunter) is held to reading with every worker it launches, neither applies nor follows
  up a writer, and has no tool switched off on its card, until the person picks another agent in that chat.
- **Workers that change files**: *Each waits for your OK* on the card that asks, unless Settings › Experimental's
  Parallelize tasks is on: then side by side; *Side by side* or *One at a time*, with no card. One at a time, a second writer (a launch, or an earlier one sent back to work) waits
  for the one at work and starts by itself; readers and the person's own launches wait for nobody. It starts from the
  files as they stand then: apply a finished one's changes first where the next needs them. A chat's own
  `subagents.parallelize` (the Agents tab, the card's **Always accept in this chat**) is over it. One held to reading
  runs none, whatever it says.
- **Worker agents it may use**: the saved worker agents it may launch by itself with `saved_agent`: the chat's list
  (**Your agent may use**) or the ones named, Builder and Reviewer always beside them; or **Only those you choose,
  nobody else**: any other launch is refused, and the `thread` tool with it.
- **Worker checks**: `check` on the `agent` tool, one to five commands run in a worker's copy as it reports; a red one
  goes back to the worker twice before the orchestrator hears (skill **filament-agents**).
- A task-graph task it gives a sub-agent runs on its workers' models (below).

## What its workers run on

The first that is set:
1. the launch's own `model` and `effort`;
2. this chat's row for that agent (**Who runs on what**, `subagents.byCard`);
3. this chat's list (**Agents run on**, `subagents.pool`);
4. in a thread, those two of the nearest chat above it that sets one, up to the chat at the head, on whichever machine;
5. the orchestrator's **Per-worker model overrides** for that agent;
6. its **Default worker models**;
7. the worker card's own models;
8. the backing model the orchestrator runs on now.

An agent the person saved with models of its own keeps them: the lists for all workers (3, the list in 4, 6) pass it by,
and only a row for that very agent (2, the row in 4, 5) changes what it runs on.

In a thread on another machine, workers run as the chat that started it has them (4, and that machine's 7 and 8) where
the thread's machine runs the same model at the same provider; where it does not, the next of these, and the launch says
so (skill **filament-threads**).

The Agents tab's gear says each worker's model and where it comes from. A chat changes its own rows mid-chat; a turn
running takes them at its next launch.

## Make one, step by step

Library › **Agents** › **New orchestrator…** (beside **New agent…**; saving starts nothing):
1. **Tag**: what chats, threads and workflows name it (24 characters, it stays once saved); **Name**, **Good for**.
2. **How it thinks**: how it leads, up to 32,000 characters.
3. **Skills**: the Library's skills it leads with, as many as the person wants, each **In full** or **On demand**
   (as a worker card's: skill **filament-agents**).
4. **Permissions**: it may change files, or reads only, where another agent starts it.
5. **Backing model**: the models it runs on, first choice first, each at an effort. None: the chat's current model.
6. **Default worker models**: first choice first, each at an effort, for a worker with no override.
7. **Per-worker model overrides**: a worker agent pinned to its own model and effort, or *Same as backing model*.
8. **Stay with the chat's provider**: the models above are taken from the provider, key or plan the chat runs on, and
   a worker whose model isn't there runs on the chat's own; off, each runs where its row says.
9. **Worker agents it may use**: the chat's default list, specific ones, or only those and nobody else.
10. **Workers that change files**: each waits for the person's OK, one at a time, or side by side.
11. **Its tools** and the connectors it is given: as a worker card's, where another agent starts it.
12. **Save**.

**Change one**: its **Edit**. A shipped one is changed in place, all but its tag; each part changed shows **Put
back**, and **Put back all** (its **As it ships** row) puts all back. **Make a copy** opens the editor on one of your own; **Delete** takes one of
yours away after a sheet asks. Widening what it may ask by itself, or letting its writers start with no card, is the
person's press while the desktop app runs.

**From a shell**: `filament library agents` lists the worker agents, then the orchestrators (what each may do, what it
and its workers run on, whether its workers run side by side); `library agents show orchestrator` gives one whole.
`filament library agents add lead --orchestrator --name Lead --good-for "<one line>" --thinks "<how it leads>" --may
edit --models <first>,<then> --workers-models <a>,<b> --ask none --parallel on` makes one (`--ask default` is the
chat's list, or name tags; `--only on` those and nobody else; `--one-writer on` one at a time; `--same-provider on` keeps them with the chat's provider); `--skills <a>,<b>=demand` (`none` clears) its skills; `library agents edit <tag>` takes
the same flags, and a shipped one `--put-back workers` or `--reset`. `--json-stdin` takes what the flags leave out: `efforts`, and under `workers` its `efforts` and its
`byCard` (`{"workers": {"byCard": {"reviewer": [{"model": "<m>", "effort": "high"}]}}}`). `library agents use` is for worker agents only.

## Threads and workflows

- **A thread led by one**: the `thread` tool's `as` (`orchestrator`, `bughunter` or one of the person's); its `model`
  and `effort` then pick the backing. `filament threads start <chat> --brief <words> --as bughunter` does the same.
  A bug hunt on the side is a Bug Hunter thread whose brief names the range: it reports back by letter
  (skill **filament-threads**).
- **A workflow's orchestrator box** runs as a thread chat of the workflow, on its worktree (skill **filament-workflows**). An
  orchestrator a workflow box runs starts no workflow of its own.

## A team as a folder: a pack

A pack holds agents, their skills, connectors and settings, and the agent new chats open on: kept in git, copied to
another computer or into a server's image, and loaded as Filament starts.

1. Make the orchestrator and its workers in the Library and try them there.
2. `filament pack save <folder> --agent <tag>` saves it with every worker it asks and the skills and connectors on
   their cards. `--agents a,b`: others; `--connectors a,b`: of every chat's; `--settings model.effort,experimental.cardPrompt`:
   which of the person's defaults; `--lock on`: every chat stays on that agent and its card's models; `--lock agent`: on that agent,
   any model; `--name <words>`.
3. Set what it says it set apart: a connector names the variable that holds its key (`${API_TOKEN}`), read from the
   environment Filament starts in. Unset, that connector stays off and its row says so. What looks like a key in a file
   is refused, but not every password is known by its look: read the files before the folder is shared.
4. `filament pack check <folder>`, then try it apart: `filament start --pack <folder> --data-dir <an empty folder>`.
5. `filament start --pack <folder>` (or the variable `FILAMENT_PACK`) loads it for that start; `filament pack use
   <folder>` at every start from the next, the person's press while the desktop app runs; `pack use none` ends it.
   `filament pack` says which one runs. A Filament that runs as a system service takes `pack use` alone. Its connectors
   and hooks are programs that run: only a pack the person trusts.

- What it brings shows in the Library **from the pack**, read-only, and stands over the person's under the same tag or
  name; its settings and connectors stand under their defaults. Nothing of it is saved in their data folder.
- To change it: edit its files (`pack.json`, `agents.json`, `skills/<name>/SKILL.md`), or change the agents in the
  Library without the pack and save into the same folder: the agents named (none named: all of its own) are taken
  again, the rest stays. Then start Filament again.
- A lock moves the person's older chats onto the agent with their next turn; threads, workflow boxes, routines
  and sub-agents run as whoever started them says.
- `"composer": { "shows": ["model", "effort", "context"], "words": "…" }` in its `pack.json` keeps the message box to
  those parts, and says what an empty one reads in a new chat; `pack check` names every part when one is wrong. It is
  a look, no permission.
- A connector's program can live in the folder: `${FILAMENT_PACK}/server.mjs` in its arguments.
- A start that names a pack it cannot use does not go on, and says every reason; one kept by `pack use` is left out.

## What became of Teams

- Teams, their switch in Settings › Experimental, the `team` tool, `/team`, a team's Brief and a lead's
  read-along are gone. Orchestrators do their work: the lead is the orchestrator, its workers sub-agents.
- At the update, a chat a team led runs as the orchestrator that took its place (Builders and the teams like it:
  Orchestrator; BugHunters and Verifier: Bug Hunter). A team the person made became an orchestrator of theirs under
  its key, its lead's words and its workers' models with it. A shipped team they changed: its models moved onto
  Orchestrator or Bug Hunter, and its changed words, members or check onto an orchestrator of theirs. The left bar's card **Teams became orchestrators** says what moved, with **Open** (Library › Agents).
- A team's own chat stays as a read-only "↳ name" link under the chat it worked for: readable, no new turns. A saved
  workflow's team box reads as the orchestrator that took its place.

## Common questions

- **"Plan on a strong model, build on cheap ones"**: an orchestrator whose **Backing model** is the strong one and
  whose **Default worker models** are the cheap ones; or, in one chat, **Workers…** in the picker.
- **"Its model ran out of limits mid-turn"**: pick another model in the picker: only the backing changes, the
  orchestrator stays.
- **"Why can't I ask @orchestrator?"**: an orchestrator leads a chat or a thread; it is never asked or launched as a
  worker.
- **"Why did its workers change nothing?"**: the chat is in Read-only, or it is a thread or workflow box another agent
  started as one that reads only (Bug Hunter, or **Permissions** set to read).
- **"Where did my team go?"**: Library › **Agents** › **Orchestrators**, under its key.
