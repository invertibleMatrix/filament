---
name: filament-remote-agents
description: Load it when a sub-agent, thread, command or model is to run on another machine, or the person asks what one machine may do on another. It covers the agent and thread tools' machine, background commands there, models lent between machines, what each machine lets another do (Run its chats here, Run chats I send from it, Use my models and keys, Act without asking, Use my coding agents, Full control), and watching a thread that runs elsewhere.
---

# Agents on another machine, and what each machine allows

The person's own chats across machines (one chat list, how loaded each machine is, moving a chat, Run on, Bring back,
versions) are in the skill **filament-machines**. Pairing and devices: **filament-remote-access**. A thread's own
rules: **filament-threads**. One check on every machine: **run-everywhere**.

## In four lines

1. A sub-agent, a thread or a command goes to another machine by `machine` on its tool. This chat stays here and leads.
   To take this chat itself there, move it (skill **filament-machines**).
2. Look before you send: `list_machines: true` says how busy each machine is, its memory and disk, its models and
   clones.
3. What runs there is held to what that machine allows. The grants are the person's press: say where the switch is, and
   never work around a refusal.
4. Never print, copy or pass on the owner key (`owner.key`), a device token or a pairing code.

## Agents, commands and models on another machine

A chat of yours is offered `machine` on these tools whether or not one is paired, so a pairing changes no tool mid-chat:
Filament's list of who the agent tool launches names the machines paired now, and with none paired a call that names
one is refused in words that say how to pair one.

A Codex worker uses the receiving machine's account and history settings. Check `list_machines` before starting.
If it warns that workers run as chats, they can appear in Codex Recents. For separate history, update Filament
on both machines and select a model from a separate Codex profile on the receiving machine.
Worker speed is sent per turn. Without a preference the receiving machine uses its own defaults. If the
machine list warns that speed cannot be passed, update Filament there before using explicit Standard or Fast.

- **The agent tool**: `list_machines: true` lists the machines with their system, how busy the CPUs are, free memory and
  disk, GPU and clones;
  `machine` runs a sub-agent there, `cwd` picks a folder there (with none: its own copy of this folder), `changes`
  hands it a patch (`running`, `turn`, `uncommitted`, `since:<ref>`); in its own copy, of what the copy holds: an
  edit made after the copy was taken is in neither. A saved agent, a graph task, a provider and a
  context other than none are refused with `machine`. A follow-up goes by `agent_id` alone, where its launch ran: one
  that names `machine` again is refused, and so are words sent while it works.
- Leave out `cwd` to send a workspace. Check the selected folders, new untracked files and exclusions on the copy
  card. A follow-up uses the same remote copy. If the latest changes fail to come back, **Changes** still shows
  the last complete result. Check which result you are applying. With `overlap: "mine"`, run each reported
  `git diff` in the repository it names to see the builder's version. Remote copies take neither `sync` nor
  `send_back`.
- A single-repository copy stays its chat's for half an hour after a turn. Then a new launch may take it, and a
  follow-up whose copy went is refused. In a folder of the person's there (`cwd`), its changes stay there: have it
  commit its own change alone on a branch of its own and push that branch, then fetch it here.
- **A thread there**: the `thread` tool's `machine` starts a chat of its own on that machine, linked to this one, on
  the model named or this chat's where it answers there, in a copy of this folder (the person is asked before a
  project's first copy to a machine) or a folder there. It runs no turn here; the two write letters, held here while
  that machine does not answer; its work in a copy comes back as a branch here. `filament threads start <chat>
  --on-machine <name>` from a terminal. Skill **filament-threads**.
- **Background commands**: `bash_background` (Filament's loop) and `background_command` (Claude Code, Codex, Cursor)
  take `machine` and `cwd`. Up to an hour each, at most 8 at once on a machine. A coding agent's call that asks returns
  as soon as its permission card shows; **Deny**, or a card let go at the turn's end, ends the command. A dropped
  connection stops nothing; where that machine does not answer for 6 minutes, the command is ended here and a stop
  sent there.
- Each runs in this chat's permission mode there, as far as that machine allows: Full access runs unasked only where
  **Act without asking** or **Full control** is on; otherwise it acts as Edit automatically. Its asks come to the
  person's chat as "On Studio, it asks to run …" with **Allow** / **Deny**: only the person's press answers.
- A sub-agent silent for 5 minutes is said unreachable; it may still be running there.
- **Models**: with **Use its models and keys** on, that machine's models appear in the picker under a tab named for it
  (`studio/llama3.3`). Not lent: coding agents' models and models lent from a third machine.
- **Copy keys…** on a machine's details copies chosen provider keys there (nothing ticked at first); **Sign in there…**
  opens that machine's Settings › Coding agents in place.

## What a machine lets the others do

On each machine, Settings › Machines, the other machine picked:

- *On <this one>, <machine> may* (the person's grants to it): **Run its chats here** (holds the next), **Run chats I
  send from it** (Run on), **Use my coding agents**, **Use my models and keys**, **Act without asking**, **Full
  control** (asks first; holds Act without asking and Use my coding agents), **Use my browser** (the browser of the
  person's chats there); its copies with **Clear…**; **Unlink…** at the end.
- *On <machine>, <this one> may*, a line that opens: **Run my chats there**, **Use its models and keys**, **Full
  control**, and what only that machine sets, with **Change there**. Under *In this window*: **Sign in there…**.
- Everything starts off. Another machine's agents never reach Settings, keys, providers, pairing, devices, the
  terminal or the person's chats, and a chat they started sends no sub-agent or command on to a third machine and
  uses no third machine's models, Full control included.
- Without Full control, their folders are `agentLoop.roots`, else the person's project folders, never a home folder,
  a drive root, a share or credential folders, and memory is off for them. Any call naming Filament's data folder is
  refused in every mode; their agent may read, by its path, only the one file Filament kept for that conversation (a
  part of a Filament tool's answer its program cannot take, such as an image or a sound). Their read, search and `lsp`
  calls, where Filament judges them, never reach a credential folder or a repository's `.git`, and an `lsp` answer
  leaves out places there. Credential folders hold keys, a cloud's or a forge's tokens, a keyring, a browser's profile,
  and each coding agent's sign-in, as Filament's catalogue of agents names its folder (`~/.claude`, `~/.codex`,
  `~/.cursor`, `~/.grok`, `~/.gemini`, `~/.copilot`, `~/.qoder`, `~/.config/glm-acp-agent`…).
- **Act without asking**: `auto` runs their work unasked, and such a command can do whatever the person's account there
  can. **Use my coding agents**: their chats run on that machine's coding agents and sign-ins; Codex's sandbox and Cursor's
  own tools read without asking, as far as the person's account can, and so does Claude Code inside its folder. Codex
  still reads the person's `~/.codex/AGENTS.md` and `~/.codex/skills` there; Cursor's command line loads
  `~/.cursor/mcp.json`. Either only for a machine of yours.
- **Full control**: their chats start in any folder but Filament's data folder and get the person's MCP servers,
  skills and memory there. A command they run can read and change Filament's keys and `owner.key`, and, on a server
  with no app, pair a device of its own that outlasts Full control. Only for a machine of yours.
- Switching **Run its chats here** off stops their running turns and commands, and refuses their next call; **Full control** off
  stops them too, and their next turn is fenced again.

## Watching a delegated thread

A laptop paired with a desktop can **Watch** a thread the desktop started on a build server. The server’s owner
approves one device and one thread in **Settings › Machines › Chats others may watch**. A view lasts up to 15 minutes.
After a disconnect the viewer tries to read again. If either machine lacks thread views, connect to the host
directly. **Open directly** uses a separate pairing with the host. Use Settings › Machines › **Add** first if needed.
See **filament-threads** for the CLI commands and history controls.

## Common problems

- **"lets no chat of yours run there"**: Run on (or Agents) is off on that machine's card for this computer.
- **A sub-agent or command finds no clone there**: give `cwd`, or let it work in its own copy; never clone unasked.
- **An unpushed commit there**: push it, or hand `changes: "uncommitted"`.
- **Copy keys does nothing**: the app attached to a Filament it did not start.
- **A machine does not answer**: skill **filament-remote-access**.

## Commands

| Command | Reads only? |
| --- | --- |
| `filament threads start <chat> --brief <words> --on-machine <name> [--copy]` (a thread there; skill **filament-threads**) | no |
| `filament machines [--load] [--json]` (the machines this command line is connected to, and how loaded each is) | yes |
| any command with `--machine <name>` or `--url <address>` (or `FILAMENT_MACHINE`): run on that machine's Filament | as the command |
