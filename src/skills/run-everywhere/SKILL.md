---
name: run-everywhere
description: Load it when the person asks to run something on all their machines, on each OS or "everywhere", or to find what fails only on one machine. It runs the same check on every machine paired for Filament's agents (the test suite, a build, a page's screenshot) in parallel, and answers with one table of what passed where.
triggers: run everywhere, every machine, all machines, each machine
---

# One check, every machine

Your background command takes `machine` — `bash_background` in Filament's own loop, `background_command` for Claude
Code, Codex and Cursor — and so does your `thread` tool. Filament's list of who the agent tool launches names the
machines paired for its agents; with none paired, the `thread` tool's `action: "machines"` says how to pair one: tell the
person, and stop there. Sub-agents run on this machine alone.
This is how to run one check on each of them at once and say plainly what passed where.

## In five lines

1. List the machines first: the `thread` tool with `action: "machines"`.
2. Make every run test the same code: this machine's commit, reached on each machine and printed by the run.
3. Start every run in one reply, in parallel, this machine's too — never one machine after another.
4. A machine that does not answer, or refuses, is a row of the table, not a stop.
5. Answer with one table, then one line on what differs between machines.

## 1. Which machines

Call the `thread` tool with `action: "machines"`. Each machine comes with whether it answers, its system, CPUs and
load, memory, GPU, and its clones of this project with their branch and whether they are clean.

- The machines the person named; else every machine that answers and has a clone of this project — and this machine.
- One without a clone gets no command: a thread runs there instead, in its own copy of this folder (section 2);
  where its Filament makes none, the start says so, and its row does. Do not clone a repository on another machine
  unasked.
- One that does not answer now: its row says why, in the words that list gave.

## 2. The same code everywhere

Note this machine's commit and branch, and whether they are pushed: `git rev-parse --short HEAD` and `git status -sb`,
whose first line says `ahead` where commits are not.

- A commit reaches another machine only by a push. One not pushed cannot be fetched there: say so and ask the person to
  push it before the runs. A run started before that cannot reach it there, and its row says so.
- Leave the person's checkout there as it is: its branch, its HEAD and its uncommitted work. A run on a clone goes in a
  worktree of the commit beside it, made for that run and taken away after: `<commit>` is this machine's whole commit
  (`git rev-parse HEAD`), never a branch, whose tip there may be another; `<folder>` a new folder beside the clone, a
  name of its own for each run, always quoted.
- A thread started with no `folder` works in its own copy of this folder there, sent as it stands: this commit and
  its uncommitted files, pushed or not, with nothing to reach. What `.gitignore` leaves out is not sent: it installs
  the project's dependencies there before its check. Held back here as well: a secret's file git does not track (by
  its name, or a private key by its first lines), a file over 100 MB, and a link that leads out of the folder. A check
  that needs one of them fails there for want of it, not for the code: say so in the brief. In its copy, HEAD is a snapshot Filament made, not this commit: its row's Commit is this
  machine's, with *+ uncommitted* where uncommitted files went.
- Every run prints the commit it ran at (`git rev-parse --short HEAD`) before its check: the table's Commit column is
  what ran, not what was meant.

## 3. Start them all at once

Two ways; pick by what the check needs. Either way this machine's run starts in the same reply, as a command here.

**A command** — when you know what to run and only need its output: the suite, a build, a script. One background
command per machine with `machine` (and `cwd` where its clone is not the one that list matched), and one for this
machine without `machine`. Each command does it all, in that machine's shell: reach the commit in a worktree of its
own, print it, run the check —
`git fetch && git worktree add --detach "<folder>" <commit> && cd "<folder>" && git rev-parse --short HEAD`, followed
by the project's install and its check. After reading the output, return to the clone. Verify the temporary
checkout belongs to this run and contains no work to keep. Move it aside to an unused sibling, then run
`git worktree remove "<folder>"` only after the original path is absent. Git can delete files behind a junction.
If Git refuses, put the folder back if its path is still free. On success remove the moved copy with a tool
that unlinks junctions and symlinks without entering them. If in doubt, leave it and report its path.
Each runs in this chat's permission mode there, as far as that machine lets this machine's agents (Auto only where it
lets them work without asking); what it asks comes to the person here. In Filament's loop read each one's output as it
ends (`bash_output`); a coding agent's `background_command` hands its result back whole as it ends.

**A thread** — when the run needs judgment there: a machine with no clone, or uncommitted work to test (with no
`folder` it works in its own copy, section 2), reading a failure, a screenshot of a page that machine serves. In one
reply, one `thread` call per other machine with `machine` and `notify: true`, which hands its first reply back to you, and
this machine's run beside them as a command. The person is asked before a project's first copy to a machine. Brief each
the same: the commit, the command, and the report you want back — pass or fail, counts, the first failure's lines,
how long it took, the commit it ran at, and where any file it made (a screenshot) lies there. Each stays in the left
bar under this chat; once its row is in the table, tell the person they can archive it.

Do not wait idle: start them, then go on or end your turn — each report and each command's end comes back to you.

## 4. One table

| Machine | System | Commit | Result | Time | First failure |
|---|---|---|---|---|---|
| This machine | Windows 11 x64 | a1b2c3d | 12,564 passed | 4 min 30 s | — |
| Studio | macOS 15 arm64 | a1b2c3d | 2 failed of 12,566 | 6 min 10 s | `dist/mac: codesign: no identity` |
| Build box | — | — | did not answer | — | its words from the list |

Then one line: what differs, and where to look first ("fails on macOS alone, at signing: the identity is missing
there"). Each row is what that run said, never rounded up: a run that did not start says it did not, and why; one
that ran at another commit says which.

## Examples

- "Run the tests on all my machines" — the suite as a command on each, this machine's with them; one table.
- "Does the Mac build still work?" — the build on the machines whose system is macOS; a thread where one keeps no clone.
- "Screenshot the login page on each OS" — a thread per machine that serves the page and runs the project's own
  screenshot command there; its first reply says where the picture lies on that machine.
