---
name: filament-teams
description: Teams in Filament (an Experimental feature) — a lead that plans, briefs and checks with workers of its own, the two that ship (Builders, BugHunters), putting a team in charge of a chat or sending one on the side, the Brief, the models a lead and its workers run on, a team's check, its result and where it goes, Resume, and making or editing a team step by step in Library › Agents and teams. Load it when the person asks about teams, wants a team made, changed, sent or put in charge, asks what a team runs on or where its result went, or when you send one with the `team` tool.
---

# Teams

## In seven lines

1. A **team** is a **lead** (plans the work, briefs workers, checks what they bring) and **workers** (saved agents in
   seats). Off until Settings › Experimental › **Teams** (`experimental.teams`).
2. Two ship: **Builders** (its own lead card, also named Builders, with Scout, Builder, Tester, Reviewer; it changes
   files) and **BugHunters** (its lead with a Hunter and a Checker; it finds bugs and checks claims, and fixes none).
3. **In charge**: the lead takes the main agent's place in the chat, a gold band over it, until **Back to your agent**.
4. **On the side**: the team works in a chat of its own tied to the person's; its result always comes to the person,
   and to the main agent too only where a switch sends it.
5. The person sends a team from its **Brief**; nothing starts before **Send**.
6. The main agent's `team` tool sends a team on the side only where the chat lets it (BugHunters at first) or the
   person's newest message names that team; it never reads a result.
7. Every agent shares each model's **Agents at once** limit (Settings › Providers): a busy worker waits for a slot.

## Turn teams on

Settings › Experimental › **Teams**. Off, no team starts and nothing offers one: `/team` says teams are off (`/team off`
still gives a chat back), the agent has no `team` tool, and a chat a team led is answered by the main agent, its setting
kept. A team already at work finishes.

## Make a team, step by step

1. Library › **Agents and teams** › **New team…** (by the page's title), or **Duplicate** on any team (it opens filled,
   named "… copy"; nothing is saved until **Save**).
2. **Name** it; its key is the name in lower case with hyphens (*Parser Crew* is `parser-crew`), for `/team <key>`
   and `@<key>`. A name is one line of at most 40 characters; `off`, `help` and `list` cannot be keys.
3. Pick its **lead**: any agent in the Library, shipped ones included, but another team's own lead (Lead is a place
   in a team, not a kind of agent). To change how a lead thinks, edit its card, or copy the card and pick the copy.
4. Add **workers**: up to twelve seats, each an agent from the list with a line of what this team asks of it. A seat
   may have a name of its own (one card can sit twice: Builders seats Reviewer as Scout and as Reviewer) and its own
   model and effort.
5. **Workers run on**: the team's models for its workers, in order, each at an effort; **Add a backup** once one is
   picked. Left empty: each worker's card's models, else the chat's list, else its lead's model.
6. **How it runs**: **Read-only on the side** (neither lead nor workers change a file there), **Lead runs on** (models,
   first choice first, with backups; in charge, a lead runs on the chat's model), and **Check**: one command line (`npm
   test`) every worker that changes files is given and that Filament runs when the worker reports. Refused where it
   installs, cannot be undone or hides a failure.
7. **Your agent**: **May use it** (the main agent may send it by itself), and what happens then: **Gets the result
   when it finishes**, **BugHunters checks it first**.
8. **Save**. Save waits until there is something to save; the foot says why a save is refused (a team needs a name, a
   lead and at least one worker). Saving starts nothing.

**Edit** changes a team later (its key stays when its name changes). A team the person made can be deleted after a
sheet asks. A shipped team cannot be deleted; its Name, Lead and Workers each show **Put back** where changed and
**Take Filament's** where Filament's words changed since; **Put back all** gives the whole team back, its models,
check and switches too. An agent a team uses cannot be deleted until the team lets go of it.

**From a shell**, for the person: `filament library teams` lists the teams (lead, workers, read-only, whether your
agent may start it); `library teams show <key>` gives one. `filament library teams add Parser Crew --lead <tag>
--members builder,reviewer --models <first>,<then> --lead-models <model> --read-only off` makes one (`--from <key>`
Duplicates one); `library teams edit <key>` takes the same flags (a seat `--members` names again keeps its own line,
model and name), and a shipped team `--put-back name,lead,members` or `--reset`. A seat's own name, line, model and
effort, the check (a press) and what a fire does go as JSON with `--json-stdin` (`{"members": [{"tag": "builder",
"line": "…", "model": "…"}], "check": "npm test"}`). Where your defaults keep their own `subagents.teams`, new chats
take it over what `use` writes, and `use` says so.
`library teams use <key> on` is **May use it**, the person's press while the desktop app runs, and so is making a team
your agent may start change files; `library teams remove <key> --yes` deletes one of the person's. Say what the team
will be before making it.

## Put a team in charge

- `/team` lists the teams with who leads whom; `/team <key>` puts one in charge from the next message; `/team off`
  gives the chat back. Or the team's **Brief**, **In charge**; or Overview › **Who runs this chat** › **Put in
  charge…**.
- While it leads: a gold band (*Builders is running this chat*), the message box reads *Tell Builders' lead*, a gold
  divider where it took over, and the **Team** widget beside the context ring. Its lead runs on the chat's model.
- The lead's orders go out at once: it launches workers, messages them and applies their changes (into the folder,
  committing nothing). A worker that edits works in its own git worktree, fenced there even in Full access.
- A team that changes no file makes the chat read-only while it leads; the model chip reads *Read-only*. Its lead and
  workers still read where the chat's mode lets the main agent read, as a Reviewer does: Full access, anywhere;
  Read-only, inside the folder.
- **Back to your agent** (on the band, the team's pane, the Team widget) asks on a sheet with what the cache costs
  again once; it waits while a turn runs, a question waits or workers are at work.

## Send a team on the side

1. Open its **Brief**: the Agents tab › **New agent** › a team › **On the side…**, the message box's **+** › **Send a
   team…**, **Brief…** on a team's card, or a message that starts with its name (`@bughunters look over the parser`;
   Enter opens the Brief with those words; nothing goes to the main agent).
2. **How should it work with this chat?** On the side (or In charge).
3. **What it is to do**: the words, addressed to its lead. Chips narrow it: since my last message, the newest turn's
   changes, files with changes.
4. **Options** (one fold): for BugHunters **What to hunt in** (empty: uncommitted work and the files this chat changed;
   or `since main`, `main..HEAD`, files and folders by commas); **What its lead reads** (**This whole chat**, or **Only
   what you write here**); **When it's done**: its result always comes to the person; **Check it with BugHunters
   first** and **Hand its result to your agent** are off unless turned on; **The team**: its lead's model and effort,
   its workers' model and effort, each said with whose it is.
5. **Send** starts the lead. While the main agent works, In charge sends as **Send — hand over after this turn**.

Several teams can work beside one chat. Each is a row on the Agents tab (*on the side*) and, for the day, a row in the
left bar under its chat (*↳ BugHunters*, its state), led by its lead's maker's mark; resting the pointer on it opens
its chat's card.

## While it works, and its result

- Its row's pane is a live board: the lead's frame (model, what it does, newest words, rounds, spend) and a frame per
  worker; a dashed frame waits for a slot. A worker that asks shows **Deny**, **Always allow**, **Allow** over the
  frames; unanswered past `loop.cardWait` (Settings › Permissions › **Cards wait for your answer**), the worker hears
  no and goes on. **Room now** says how busy each model is.
- A worker's card: **Message** (words it reads at its next step; its lead is told), **Stop**, and after a failure
  **Send back** or **Start fresh**.
- **Stop** ends the lead and every worker. **Open its chat** (**Ask its lead** once done) goes to the team's own chat.
- The result card: counts (*7 found*, *3 more unsure*), the top three, **Send to your agent…** (puts the result in the
  message box as an attachment for the person to send with their words), **Verify, then send…** (BugHunters checks
  the claims first), **Ask its lead**, **Open beside**.
- After a restart a team says *Stopped*: **Resume…** opens its chat with "Go on from where you stopped." in the box. It
  never goes on by itself. Deleting or archiving the main chat takes its teams beside with it.

## What a team runs on

The first that is set:
- **The lead on the side**: the Brief's pick, this chat's rows for its lead (the Agents tab's gear › **Who runs on
  what**), the team's **Lead runs on**, its card's models, the chat's model. In charge: the chat's model.
- **A worker**: its lead's launch, its seat's own model, the Brief's pick, this chat's rows for its workers, the
  team's **Workers run on**, its card's models (this chat's rows for the card first), the chat's list, its lead's
  model; at its row's effort, else as hard as its lead.

Before the first send, the Start's Sub-agents card says it for the team chosen under **Who runs it**, a row each: the
lead (*Chat's model*), each worker by its seat's name with its model and whose it is (*Team seat*, *Team default*,
*Chat's model*, …), and the team's **Team default**; its lead may still choose another as it runs. At work, a worker's
model whose seat names another says *configured* and that one in its hover.

A model that cannot run now is said in the Brief with why, and Send refuses a picked one until another is picked.

## The `team` tool (the main agent's)

| Action | What it does |
| --- | --- |
| `send` | Starts a team on the side: `team` (key or name), `ask` (what to do, 4,000 characters), `range` (a hunt's), `model`, `provider`, `effort` (its lead), `workers_model`, `workers_provider`, `workers_effort` |
| `status` | Which teams run beside this chat, on what, how far each is, which wait for the person, and which there are to send |
| `note` | One line (`note`, 600 characters) before the lead of a team at work, read at its next step |

- It sends only the teams in `subagents.teams` (for every chat, `agentLoop.subagents.teams`; BugHunters by default),
  or one the person's newest message names. Others are refused in words: name the fitting one in the answer.
- It never reads a result and has no say where one goes: the chat's `engine.agentTeams.notifyWhenDone` and
  `engine.agentTeams.verifyFirst`, else the team's own switches, else off.
- The Start board's Tools card › **Teams beside** switches it off for a chat (`team` in the map `loop.tools`). A team's
  lead, a worker, a sub-agent and a team's own chat have none. Coding agents get it over Filament's MCP server.
- Ask for models as the person says them: "BugHunters with its lead on Opus and its workers on Haiku, low effort".

## How a lead works

- It plans the whole work before its first launch: the parts, who does each, how they meet, each part's check.
- A worker's brief has **Check** (commands that prove it done) and **May run** (others it needs); in its worktree they
  run without asking. Filament runs the check when it reports; a red one goes back to it, twice at most.
- After an apply, Filament checks the folder with the change in a worktree of its own; a check the change broke undoes
  the apply and sends it back.
- **Attempts**: a brief with a check may run as two or three workers at once; the first whose check passes wins.
- A worker may ask its lead where its brief leaves a choice open; the lead answers first.
- **Reads along** (`engine.supervise`, on unless turned off) looks at each worker every five minutes
  (`engine.lookSeconds`) and at once on a sign; set on the team in charge's pane.

## Common questions

- **"Make me a team of a planner and two builders on cheap models."** Teams on, then the steps above; the agent says
  each field.
- **"Why can't my agent send Builders?"** Not in the chat's `subagents.teams`; the person names it in a message, or
  sends it from its Brief.
- **"Where is the team's result?"** On its card in the Agents tab and in the chat (*BugHunters' result*); the main
  agent has it only after **Send to your agent…**, with **Hand its result to your agent** on, or, for a team it sent
  itself, where the team's **Gets the result when it finishes**, the chat's `engine.agentTeams.notifyWhenDone` or that
  switch on its card is on.
- **"It stopped after a restart."** **Resume…** on its card.
- **"Workers wait for a slot."** Each model's **Agents at once**, Settings › Providers.
