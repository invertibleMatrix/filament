---
name: filament-agents
description: Filament's agents beside the main one — builder and reviewer sub-agents, saved agents and their cards, worktrees and applying their changes, models and effort for them, the card that asks before a builder starts (Parallelize tasks), teams, envelopes and letters, threads, flows, and the task graph with its checklist, checks, checkpoints and notes. Load it when the person asks how to run agents side by side, why a sub-agent did or did not do something, how to plan, or how teams, flows and threads work.
---

# Agents beside the main one, and the plan

## In seven lines

1. A chat has one **main agent** (the one that answers). Beside it run **sub-agents**: a **builder** (changes files,
   in its own copy) or a **reviewer** (only reads), launched with the `agent` tool, and **saved agents** (cards).
2. A sub-agent sees nothing of the chat unless `context` says so: brief it whole.
3. A builder's change waits in its worktree until `apply_changes` (or the person's **Apply**) brings it in.
4. With **Parallelize tasks** off (Settings › Experimental, `experimental.parallelizeTasks`), a launch that changes
   files waits on a card the person answers; reviewers are never held.
5. Work of more than one step is planned: short steps on the **checklist**, branching or long work on the **task
   graph** (`tasks`).
6. Never ask a running agent to stop by a letter: stop it with `agent_id` and `stop: true`.
7. Teams are off until Settings › Experimental › **Teams** (`experimental.teams`).

## Sub-agents: the `agent` tool

| Field | What it does |
| --- | --- |
| `description` (required), `prompt` | a few words for the person; the whole task |
| `subagent_type` | `builder` (the default) or `reviewer`, or a card's tag |
| `saved_agent` | a saved agent the person's newest message names |
| `model`, `provider`, `effort` | only where the person asks; `list_models: true` lists them (`effort`: model, low … max) |
| `run_in_background` | true: the report comes as a message or a sealed envelope; `wait` waits for it |
| `agent_id` with `prompt` / `stop` / `apply_changes` / `mark_applied` / `sync` | follow up, stop, apply its change, mark it applied, bring this folder into its copy |
| `overlap` | where its change overlaps edits here: `markers`, `mine`, `send_back` |
| `context` | `none` (the default), `folded`, `window`, `fork` (a live copy; the loop only) |
| `changes` | hand it a patch: `running`, `turn`, `uncommitted`, `since:<ref>` |
| `attach` | up to 8 files or pictures |
| `machine`, `cwd`, `list_machines` | another machine (skill **filament-machines**) |

- A coding agent's `agent` tool waits by default (`run_in_background` false), takes no `fork`, and has `task` to tie
  a launch to a graph task.
- **Its copy**: a git worktree under `.git/filament-worktrees`, no branch. No repository or no commit yet: it works in
  the chat's folder. Copies are kept for follow-ups; past four unused, the oldest goes. Setting
  `subagents.worktree` (**Their own worktree for edits**), and `subagents.workspace` (auto, patch, worktree, folder).
- **May do** (a card's level): read only, runs in its own copy with nothing kept, or edits in its own copy that the
  person applies. A call lowers it, never raises it, and the chat's permission mode is over all of it.
- A sub-agent the main agent launched by itself never asks the person: a call that needs a yes is refused, and its
  report says what it would have run. One the person started (the Agents tab, `/subagent`) and a team's worker wait
  for the person's **Allow**, **Always allow** or **Deny**, the question in its thread and above the chat's box.
- **Models**: with none named, this chat's rows for that kind, else the card's, else the chat's list
  (`subagents.pool`), else the main agent's model. How many run at once is each model's **Agents at once** in
  Settings › Providers. A graph task runs on the main agent's model.
- `wait` (`seconds`, at most 600) returns when a report lands or a message comes; a `sleep` while one works is refused.

## Saved agents, and the Agents tab

- A card: tag, name, what it is good for, how it thinks, what it may do, its models, what it sees. Six ship: Product,
  End user, Builder, Reviewer, and the two team leads (Builders, BugHunters). Library › Agents and teams makes,
  copies and edits them.
- The main agent may use a card ticked **Your agent may use it** (Builder and Reviewer always) or one the newest
  message names; a card then says *The main agent asked*, with **Overrule**.
- `@product …` at the start of a message goes to that agent alone; a tag later in the message is for the main agent
  to use, and is said when unused.
- **Agents tab** (Alt+3): *In charge of this chat*, *Needs you*, *Working*, *Done*; its gear holds this chat's
  **Your agent may use**, **Who runs on what**, **Agents run on**. **Start…** (Alt+A): **Catch me up**, **Review my
  last change**, **Try it in a copy**. `/btw <question>` asks a reviewer aside.
- **The card that asks** (Parallelize tasks off): it names each held launch, its model and where it works:
  **Accept**, **Always accept in this chat**, **One at a time** / **Keep it with the agent**; it starts by itself after
  60 s. With Parallelize tasks on, the agent starts independent graph tasks on sub-agents itself.

## Teams (Experimental)

- A **lead** that plans, briefs and checks, and **workers**; both saved agents. Shipped: **Builders** (Scout, Builder,
  Tester, Reviewer) and **BugHunters** (Hunter, Checker; it fixes nothing).
- `/team` lists them, `/team <name>` puts one in charge (a gold band: **Back to your agent**), `/team off` gives the
  chat back. Library › Agents and teams › **New team…** (a name, a lead, at least one worker, up to twelve seats).
- **On the side**: a team runs in its own chat tied to yours, several at once (the left bar shows three under the
  chat); `@builders …` opens its brief. Its result always comes to the person; **Hand its result to your agent** and
  **Check it with BugHunters first** (off unless turned on) send it on too.
- The main agent's `team` tool (`send`, `status`, `note`) sends only the teams in `subagents.teams` (BugHunters at
  first) or one the person names, and never reads a result itself.

## Envelopes and letters

- A result that lands while you work comes as one sealed line; the `envelope` tool opens them oldest first (`count`,
  `all`). What lands while you wait arrives opened. The chat's Context tab › Other agents' results: **Sealed** or
  **Whole** (`subagents.envelopes`).
- **Letters** between chats: `to` (a chat the person tagged, one that wrote to you, a linked thread), `subject`,
  `text`, `reply: true`; an answer with `answer: "lt_…"`. A sub-agent writes `to: "lead"`; the main agent writes a
  running sub-agent by its `sa_…` id. At most 20 letters while the person is silent, 20,000 characters each.

## Threads

The `thread` tool starts a chat of its own in the left bar, linked to this one: an advisor on another model, a worker
that owns a part, a project in another folder. Its first message is your `brief` (never read as the person's words);
`title`, `model`, `provider`, `effort`, `folder`, `notify`. The two write each other letters. At most 5 per message
of the person's.

## Flows

Saved agents and teams in steps beside a chat: steps run in order, a step's boxes side by side; a box gets the
person's words and the results of the boxes it `needs`. Boxes: an agent, a team, or **You** (the person's review: Go
on, Send back to, Stop the flow). A gate box answers `Verdict: go` or `Verdict: not yet — why`. `/flow <words>` has
the agent draft one with the `flow` tool (`read`, `draft`, `edit`, `offer`); only the person's **Start** runs it.
In a flow the chat's agent drives in place, `box` stops, skips or retries a box, or at a gate goes on or sends back
(`stop`, `skip`, `retry`, `go`, `back`), and `stop` ends the flow.
At most 10 steps, 6 boxes a step, 24 in all.

## The task graph and the checklist

- **Checklist** (`plan` in the loop, `checklist` for coding agents): `items` with `status` pending, doing, done,
  blocked. Each item is a task of the graph (p1, p2, …). While a task you added runs, a checklist is its steps.
- **Graph** (`tasks`): actions `add`, `start`, `pause`, `done`, `change`, `drop`, `close`, `show`, `keep`, `read`,
  `find`, `offer`, `parallel`. A task: `id`, `name`, `needs`, `writes` (files it changes), `acceptance` (done-when),
  `check` (1–5 commands Filament runs itself once you mark it done: red reopens it, fail-then-pass is **flaky**),
  `under` (a sub-task of a step), `thread` (a memory thread it finishes), `found_by` (a hunt's finding).
- `done` takes `summary`, and `evidence` where there is acceptance and no check. `pause` takes a `checkpoint`, handed
  back whole on `start`. `keep` saves notes and files behind a task (they survive compaction); `read` and `find`
  them. `offer` asks the person whether to plan first (Light, Standard, Deep, Just do it); `parallel` suggests ready,
  independent tasks for sub-agents on a card.
- The graph is always on, up to 400 tasks; the **Plan** tab draws it live, and `/graph` shows it as text, as its
  planner reads it. `/plan` runs a read-only
  turn that ends with **View the plan**, **Approve**, **Amend**. **Hunt for bugs** on a done task sends a reviewer.

## Common questions

- **"It didn't know what we discussed"**: a sub-agent sees only its brief unless `context` or its card says more.
- **"Where are its changes?"**: in its worktree until **Apply** or `apply_changes`.
- **"Why a card before a builder starts?"**: Parallelize tasks is off; **Accept**, or **Always accept in this chat**.
- **"How many at once?"**: each model's **Agents at once** in Settings › Providers.
- **"Why can't the agent send Builders?"**: teams are off (Experimental), or the team is not in the chat's list.
