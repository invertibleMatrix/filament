---
name: filament-machines
description: Load it when the person works across machines, to move or continue a chat there or here, bring work back, see which machine is free, or why one is silent. It covers Filament on the person's paired machines: one chat list with one row per chat, how loaded each machine is, the machines menu and page, Continue on another machine, Continue here, Bring back changes, Run on, and versions.
---

# Filament across your machines

The person sits at one computer and works on any. Every machine's chats are in the one left bar, and a press opens a
chat where it runs. Around this skill: agents, commands, threads and models on another machine, and what each
machine lets the others do: **filament-remote-agents**. Pairing, the ways in (network, Tailscale, an SSH tunnel),
devices and the owner key: **filament-remote-access**. A server, a cloud VM, a Windows host or a Mac with no one at
it: **filament-servers**. One check run on every machine at once: **run-everywhere**.

## What the person says, and what it is

| They say | It is |
| --- | --- |
| "Continue this on my MacBook", "move this chat to the server" | *Continue on another machine*, below: this chat goes there |
| "Bring it back", "move this to my PC" | **Continue here…** on its copy here: the chat comes home with its files |
| "Get that chat from my Mac", "carry on here with what I did there" | *Continue here*, below: any chat of that machine's comes to this one |
| "I only want the files it changed there" | **Bring back changes**: the chat stays there |
| "Start something new on the Mac" | **Run on**, for a new chat of theirs. For work this chat leads there, a thread or a sub-agent (skill **filament-remote-agents**) |
| "Which machine is free?", "Is my PC overloaded?", "What is this card?" | *How loaded each machine is*, below: `filament machines --load`, or `list_machines` |
| "Where is this chat now?" | Its row says "on <machine>"; `filament chats continue <id>` |
| "It says offline", "I see old words" | *One row*, below: the copy here, with **Try again** |

## In seven lines

1. One Filament per computer holds that computer's projects, keys, sign-ins and chats. Another machine's app, browser
   or command line only shows and drives it: a chat, its agents and its terminal stay where that Filament runs.
2. Pairing makes a **device**: a code good for 5 minutes and one claim, made on the machine being reached (skill
   **filament-remote-access**).
3. Grants are the person's: what another machine's agents may do here is switched on by their press. While the desktop
   app runs, Filament refuses pairing codes, grants and loosened settings from a shell (they need the app's own press).
   Say where the switch is; never try to work around the refusal.
4. Never print, copy or pass on the owner key (`owner.key`), a device token or a pairing code, and never put one on a
   command line or in an environment variable.
5. From the command line, `filament connect` pairs it with another machine's Filament once; then any command goes
   there with `--machine <name>`: `filament status --machine Studio`.
6. Pair, revoke, forget, grant and copy keys only when the person asked for that very thing.
7. The permission modes, by their labels: **Read-only**, **Edit automatically** (`edit`), **Ask before changes**
   (`ask`), **Full access** (`auto`).

## Words

- **The desk**: the desktop app's window driving other machines' Filaments beside this one. **This computer** is the
  local machine's fixed name in it.
- **Device**: what pairing makes. Scopes: **Full** (drives as the person), **View-only** (reads alone), an **agents'
  device** (another machine's agents, never paired by a code), and a browser on this computer paired by
  `filament open`.
- **Grant pills**: the switches on a machine's card that say what one machine may do on the other.

## How loaded each machine is

- **The machines menu** (press the machine's name in the top bar) shows each machine whole: its system, what its chats
  do, and three gauges that move while it is open: **CPU** in use, **Memory** a program can still take, and the
  **Disk** with the least room. A gauge turns orange from 85% CPU, under 15% memory (on a Mac, when macOS itself says
  memory is short), or under 20 GB that is also under a tenth of the disk.
- **Settings › Machines** has the same gauges on each card of its **Map** (its **List** has none). They are read only
  while they show, and a machine that stops answering has none.
- Where a machine is chosen, its line says how idle it is, its free memory and the free disk its projects are on: the
  sheet of *Continue on another machine*, **Run on**'s menu, `filament chats continue <id>`, and the agent tool's
  `list_machines`.
- From a shell: `filament machines --load` (`--json` for figures), this machine and each this command line is
  connected to. An older Filament there has no figures: its line says to update it, and the rest works on.
- **Overloaded while chats work there**: a card at the left bar's foot says it once, for this machine and each listed
  one: memory under 7% for 30 seconds (on a Mac, its own critical word), CPUs full for 5 minutes, or a disk under 5 GB
  and 5%. It names the chats that take the most, each with **Move…**, which opens the sheet to continue it elsewhere.
  **Not now** hides it until it happens again. Off at Settings › Machines › **Say when a machine is overloaded**
  (`ui.desk.overload`). No card for a load that is not the chats' (a game), nor with no other machine paired.
- Asked where to work, read the loads, name the machine and why in a line, and let the person choose.

## The machines menu and page

- The menu's first line opens the **Machines page**. Each machine has buttons under its gauges: **New chat** (on that
  machine), **Update…** or **Cancel update**, **In the left bar** (its chats listed here or left out), and
  **Disconnect** or **Connect**. A press on its name shows that machine whole.
- The page, **Settings › Machines**: Map and List show both directions of each link. Select a machine to open its
  inspector beside the map or at the bottom on a phone. Switches change what this machine allows. **Change on**
  opens the other machine's settings. **Add a machine** or **L** opens a sheet with a one-time code. On the other
  machine, choose **Add a machine**, then **Enter a code instead…**. On a new full desktop pairing, review the chats and
  coding agents checkbox before **Pair**. Model access, browser access and acting without asking stay off.
  **Show** reveals the tailnet name and link. **Refresh** checks every machine again.
- `filament desk map` reads saved links and incoming grants locally. Unknown access needs a desktop check.

## The desk

- Once another machine is kept, the top bar shows the **machines chip** (state dot, icon, colour, name, how many of
  its chats wait). Its menu lists each machine with **Ctrl+1…9** (⌘ on a Mac) and **Add a machine…** and
  **Update all machines…**; a machine's **⋯** holds **Colour**, **Icon**, **Show chats in the left bar**,
  `Update Filament on <name> to <version>…`, `Disconnect <name>` / `Connect <name>` and `Remove <name> from this window…`.
- **One chat list**, the same on every machine: Now's **Needs you / Working / Done** hold every machine's rows;
  **Projects** joins those of one git remote. A row that runs elsewhere ends with that machine's icon and, where it
  fits, name. A chat and its threads are one group, wherever each runs; a pinned one is under **Pinned**.
  **Group by › Machine** groups them. A machine that does not answer keeps its rows, greyed.
- **Left bar**: every machine's chats are listed by default. The filter's **Machines**, a machine's **⋯ › Show chats
  in the left bar**, its **Left bar** pill in Settings › Remote access and `filament desk hide|show <machine>` leave one
  out or list it again (`ui.desk.hidden`, one setting for all four; the filter's This computer alone leaves out all).
  Left out, its chats leave the list, Now and Ctrl+K, but for a Run on chat whose changes wait to come back; its chip
  still counts what waits, and picking it opens that machine. `filament desk` lists each.
- **In place**: pressing another machine's chat shows that machine's own page of it beside this computer's left bar;
  what is sent there runs there. **Open full page** shows that machine whole. The Start's *Your other machines* opens a
  project there the same way (its own Start; the first message starts the chat there), and **Open folder…** beside its
  projects makes a new one, listing that machine's folders. `filament chat --machine <name> <message>`
  starts in **No Project** there. Use `--folder <full path there>` to choose a project.
- **Its row's right-click menu** is a chat's whole one, done on that machine, plus **Continue here…**. Pin, Rename…,
  Archive, Mark as unread, New child thread… and Delete chat… need no more than a question here. Fork…, Move to
  project…, Move to a worktree…, Continue on another machine… and Watch this chat… open the chat in place with their
  question on it; they are off, saying so, until that machine's Filament is updated. All are off while it does not answer.
- **Needs you**: a chat of another machine that asks you stands there with the mark a chat here wears. Press it: its chat
  opens in place, and is answered there. **Clear** under Done marks those rows seen on their machines too.
- **Ctrl+K** searches chats on each machine that answers, six results each under **On <name>**.
- The tray has a row per machine with its waiting count; a notification opens that machine at the chat.

## One row for a chat that moved

- A chat that moved keeps **one row**, in its project here, with "on <machine>" under its name. The row wears the
  live chat's name, age and marks: at work, waiting for the person, unread, failed. Child threads that went with it
  stand under it.
- The chat on screen as it moves stays on screen: when the move ends, its live one takes the place of the old copy. It
  waits while the person reads further up, is on another view (Changes, Plan) or types in a pane beside it.
- A press opens the live chat on its machine, in place, ready to type.
- While that machine does not answer, the same press opens **the copy here**. It reads only, and its bar says it is the
  chat as it stood then. The live chat takes its place once that machine answers; **Try again** asks it now.
- After it went on from there to a third machine, the copy's bar says so: the chat is on the last one, and comes back
  from it.
- The row's menu: **Continue here…**, **Bring back changes…** and **Open the copy here**; a rename, a fork, a thread or a
  move from it is done on the machine that has the chat.

## Continue on another machine: this chat goes there

- The chat moves whole (child threads, memories, task graph, goal, mode) with its project, uncommitted work too: by git
  where that machine has it already, else as a **copy**. The project here stays. Only one machine can write in the
  chat. **Run on**, below, starts a new chat instead.
- **⋯** › **Continue on another machine…**, or a right-click on its row: a sheet with each machine and how loaded it
  is, the folder there, what goes, stays and is left out (folders made again there, secrets' files, what git ignores; a
  tick sends one, **All of it** everything git ignores; in the CLI `--take <path>`, `--take :ignored`).
  It needs that machine paired as **Full**, or **Full control** on; nobody presses anything there. A thread goes with
  its lead: detach it first to move it alone.
- **The project is there already** (a clone): the sheet offers *In its folder there* (or says
  why not), *In a folder of its own beside it* (a worktree) and *In a copy of its own* (CLI `--where in|worktree|copy`). No
  push or pull; home again only the chat's own branches come.
- The chat works on while files copy; the move waits for its turn to end, survives restarts, and is cancelled or tried
  again on the card over the box. A coding agent starts a new session there.
- The copy left here has **Open on <machine>**, **Bring back changes** (files alone, uncommitted, with **Undo**) and
  **Continue here…** (the chat comes home with what changed there; where both changed a file, the chat's stands and
  the one here is kept 30 days).
- **Asked in the chat you are in** ("move this to my Mac", "bring it back to my PC"): the thread tool with
  `action: "move"`, `machine` as the person names it, and `branch` for a new one. A card under your reply says what goes
  and what stays, with **Move**, **Details…** (the sheet) and **Not now**. Nothing moves before that press: end your
  reply, and never say the chat moved. A new thread there is another thing: `machine` with a brief.
- Asked about another chat, or with no thread tool: `filament chats search <words>` finds its id, then `filament chats continue <id> --to
  <machine>` or `--here` (`--from <machine>` for one that never was here); `filament chats bring <id>` for the files alone. Exit 4 with a link: give that link
  unchanged, the person's press opens the sheet. A move of the chat you are in waits for your turn to end: say so and
  end it. A move never keeps a warm cache: the first message there is read whole.
- Its branch goes as it is. For a new one there, write its name in the sheet's **New branch** (`--branch <name>`): it
  starts at the same commit with the uncommitted work on it. Once the chat is home, the project here stands on it. Not
  offered on the way home, nor without git.

## Continue here: a chat of another machine's comes to this one

- Any chat the bar lists on another machine can come here, one that never was here too: **Continue here…** in its row's
  right-click menu, in its own **⋯** while it is open here in place, or in Ctrl+K. The person is at the machine it
  comes to; nobody presses anything on the other.
- The sheet is the same, read from that machine: the folder here, what comes and what stays. The project there stays,
  and the chat there is then read only.
- Its row says *coming here* while it is on its way, with **Cancel coming here** in the menu; *did not come here* with
  **Try again** and **Dismiss** where it stopped, the reason said there. The chat stays where it was until it is all here.
- Off with its reason: a thread (it comes with its lead), a machine that does not answer, a copy of a chat that went on
  from there. A chat another machine's agents started there stays: that machine looks for it there.
- An agent of yours paired by its own device asks only for chats that left this machine. For another, the person presses.

## Run on: a new chat on another machine

- The Start's chip reads "Start a new chat in <project> on **This computer**". Its menu: **This computer**, **Auto**,
  each machine this Filament's agents keep a device on (its hover says why it would or would not take the chat),
  **Let your chats run on a machine…** (Settings › Remote access here). Desktop app only, and the chat needs a folder.
- **Auto** picks by a clean clone at your commit, how idle and how free the machine is, how many chats work there, and
  whether your model answers there; the chip says "Auto → Studio" and why.
- **Where it runs**: a clean clone there at your commit, with nothing uncommitted here, runs the chat in that clone;
  its changes come back by git. Otherwise a copy of the folder goes, uncommitted work included, after the
  person's **Send** on "Send <project> to <machine>?" (asked once per project and machine, again for a new file in no
  commit). Left behind: what `.gitignore` leaves out, secrets' files, credential folders, submodules, files over 100
  MB. Git LFS files arrive as pointers.
- For a workspace, **Run on** sends the selected repositories together, with their local edits. Check the folder
  names and the files left out before choosing **Send**. Filament asks again about new untracked files and files
  left out of a workspace. A repository added to the project later stays out. If the machine cannot take the
  whole workspace, check its copy grant and Filament version. Keep work inside the listed folders.
- The copy lives on the host under `~/Filament copies/From <machine>/…` (or `FILAMENT_COPIES_DIR`): at most 12 copies
  and 20 GB per sending machine, an idle copy removed after a week. There the chat is listed as "<project> (from
  <machine>)".
- The chat keeps its mode (else that machine's **New chats start in**) and model; its effort goes where the person
  picked it for this chat or the model's id spells it, else that machine's defaults decide; fast, its window and a
  thinking budget set for it go too. A model that does not answer there stops the send once and names the one it
  would use. The first message is words alone: attachments, a brief, `/workflow`, `/plan`, `/goal`, `/steer-fork` and
  @names are refused. So are a new worktree in **Works in** and a chat handed from a Space.
- One copy holds one chat. A turn of a chat whose copy went is refused; the next new chat there sends a fresh copy.
- The machine must allow it. Here: **Agents** on its card, on the line "What this machine may do on <name>" (Run on
  comes with it). Or on it: this computer's card, **Run on** alone.

## Bring back: a Run on chat's changes, here

- Offered once a turn ends: a card "N files changed on Studio" with **Bring back** under the row in Now, and a "↩ N"
  pill on the chat. "Bring back N files from Studio?" brings them in as uncommitted edits: nothing staged or
  committed, HEAD unmoved.
- Where your edits overlap: per file **Keep yours**, **Take its**, or **Both, with markers**.
- In a workspace, **Bring back** checks all the repositories against the copies originally sent. Look for the
  folder at the start of each path, such as `game/version.txt`. If either side changed after the preview, read
  the new preview before choosing again.
- It refuses while the chat still works there, says when it changed again since you looked, and says what the folder
  would not take. A sub-agent's copy on another machine comes back by its own apply, not Bring back.

## Versions

A machine on an older Filament is offered **Update Filament on <name> to <version>…**, and the menu **Update all
machines…**. The Windows installer build and the Mac app in Applications download the requested release and
restart when idle. **Waiting for work to finish** includes background commands such as a development server.
**Cancel the update to <version>** in the machine's **⋯**, or **Cancel update** in the notice there, calls it off; the
download stays. An update that waits goes on after that computer restarts.
If the remote app says it updates itself, update it once there in **Settings › About › Check now**.
Store builds update through their store. A server on 0.9.85 or older updates over SSH or with `filament update`
there (skill **filament-servers**). An older machine opens its whole page instead of a chat alone.

## Common problems

- **Sign in again** on a machine: it signed this one out. Make a code there, then **Pair again…** in its inspector
  here; it keeps its place and settings.
- **"Why does it say offline?"**: the machines menu says why under its name, and its hover says more. Then check, on
  that machine: it is awake, Filament is open there, and it is on the same network, tailnet or tunnel as when it was
  paired. It comes back by itself once it answers; **Disconnected** is the person's own press, and **Connect** ends it.
- **"Bring everything back"**: one chat at a time, each with its threads and its project's changes. Find them by "on
  <machine>" under their names, or in **Group by › Machine**.
- **A machine does not answer still, a certificate warning, signed out, locked out of pairing**: the ways in, the certificate
  and devices are in the skill **filament-remote-access**.
- **The sheet lists no machine, or says one lets no chat in**: pair it as **Full**, or switch **Full control** on.
- **"lets no chat of yours run there"**: Run on (or Agents) is off on that machine's card for this computer.
- **"not under any folder listed in agentLoop.roots"**: that machine lists the folders chats may work in. Pick a folder
  under one on the sheet, or add it there in Settings › Agent loop.

## Commands

| Command | Reads only? |
| --- | --- |
| `filament machines [--load] [--json]`, `filament desk [list]`, `filament desk map`, `filament status --machine <name>` | yes |
| `filament desk hide\|show <machine>` (its chats in this computer's left bar) | no |
| `filament pair`, `connect`, `disconnect`, `devices` and `open` (pairing and devices; skill **filament-remote-access**) | as there |
| `filament chats continue <id>` (where it is, which machines can take it) | yes |
| `filament chats continue <id> --to <machine>\|--here [--from <machine>] [--where in\|worktree\|copy]`, then `--confirm <value>`; `--again`, `--cancel` | no |
| `filament chats bring <id>`, then `--put`; `--undo` | no |
| any command with `--machine <name>` or `--url <address>` (or `FILAMENT_MACHINE`): run on that machine's Filament | as the command |

Reads only is not runs unasked: of these, your shell runs only `filament status` unasked, and only with `--json` or
`--help` as flags. `machines`, `desk` and `--machine` ask the person first, as every command outside that list does
(skill **filament-setup**).
