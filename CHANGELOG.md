# What's new in Filament

Each release, in plain words: what you can do now, what works better, and what was fixed. The newest comes first.
Every release's notes on GitHub start with its part of this page.

## 0.9.101

Two fixes for chats that run long. Changing the account, provider, model or effort while an agent works takes effect at its
next step again, in every chat. And chats that run for weeks stop getting heavier and slower to compact.

### Better

- **Long chats stay light.** Claude Code writes a summary each time it compacts, and in a chat that ran for weeks the
  summaries could grow until every message paid for them again and a compaction took many minutes. Filament now asks for a
  short one each time. Chats you already have get it at their first compaction after you update. If three in a row still come
  back too long, your next message starts Claude Code afresh, from your newest turns, a shortened summary, your rules and
  your tasks. The chat itself stays as it is.
- **Claude's plans by their new names,** Max and Ultra.

### Fixed

- **A change made while a turn runs is taken at the agent's next step,** not at the end of the turn. Chats on your **Fallback
  order** waited, and so did a change to a model with another context window. The chat goes on by itself from where it was.
- **Picking an account that has no room left** moves the chat to the next one in your order, and says so.
- **A restart just as a chat moves to another account** no longer loses the move.

## 0.9.100

Your agents can now start threads on any machine of yours, on the model, provider and effort you name. Update every machine
you use Filament on: a thread can name its provider only where both are up to date. It also closes seven security reports,
so update soon.

### New

- **Threads on any machine.** Ask a chat for a thread on your laptop or server, by its model, provider and effort. The
  agent asks first which of your machines answer, how busy each is, and whether it can run that.

- **A thread on another machine starts threads too,** there or on a third machine of yours. Archive the first one and its
  own go with it, on every machine.

- **A thread's agents follow its lead to another machine.** Its reviewer and the rest run on the models and efforts you gave
  them in the chat that started it. Where that machine doesn't have the model or its provider, the agent runs as that
  machine sets it, and says so.

### Better

- **One notification when you come back.** While your computer is locked or left alone, Filament holds its notifications, and
  then tells you once what still needs you and what finished. What you already read on another device isn't in it.
- **Another machine's Browser pane takes your clicks and keys at once.** **Take over** is there only while an agent drives
  the page.

### Fixed

- **Another machine's threads no longer look finished** in the left bar while they wait for a command, a sub-agent or
  their own threads.
- **Presses on another machine's Browser pane** no longer miss while the same chat is open there too.
- **An artifact that keeps data** now shows it in Safari, and on another computer's browser.
- **Numbered lists with code between the steps** count on, 1, 2, 3, where each step said 1. A code block that starts on a
  step's own line shows as one, and copies without the step's indent. Thanks to aenemo.

### Security

- **A folder from someone else can't start programs as Filament shows its changes.** A project's own git settings may name
  one. Filament's diffs no longer run it, and an agent's `git` command in such a project asks you first. If you use tools
  that set themselves up that way in a project, such as git-crypt, its `git` commands ask too.
- **Your memory folder and its backups** open for your own account alone on macOS and Linux. The guide now says what in them
  is plain text.
- **Agents' web reads** can't reach your own network by unusual spellings of its addresses.
- **Applying a sub-agent's changes** never writes through a link put in its way while it runs.
- **A connected device or program** can't fill Filament's memory with endless pieces of a message or an endless list of
  requests. Thanks to siweina for all seven reports.

### Gone

- **Sub-agents on another machine.** Ask for a thread there instead. The ones in your past chats can still be read, and
  their changes still apply.

## 0.9.99

This one keeps your chats going while you are away: when a plan's limit cuts a turn short, the chat goes on by itself. And
any machine of yours now shows and opens the chats of all the others. Update every machine you use Filament on.

### New

- **Chats go on by themselves when a limit cuts a turn short.** A chat on your **Fallback order** moves to your next
  account, then to the next model in the order, or waits for the first limit to reset and goes on then, also after a
  restart. It still stops where you asked it to, and never spends money you have not allowed. To look at each cut turn
  yourself, turn off **Go on in a new turn when a limit cuts a turn short** in the order.
- **More than one Fallback order.** Press **+ New preset** to keep a second one under a name, for the night say, and pick
  the one a chat follows in the model picker. It tells you what could stop the chat while you are away.
- **A model, effort and context window for each row** of a Fallback order.
- **Every machine's chats, from any of them.** Pick another machine and its left bar lists all your machines' chats, too.
  Press one and it opens in place, live. Ctrl+K and the chat shortcuts work on it where it runs.
- **Another machine's projects have their whole menu,** with their Space, and **Show archived** lists every machine's
  archived chats.
- **Your look and shortcuts are the same on all your machines.**
- **Localhost links from another machine open here.** Press one in its chat and that machine's server opens in this
  computer's browser.
- **Another machine's browser plays as smooth video,** up to 60 frames a second, on less data than before.

### Better

- **Codex has a folder of its own,** so chats you start in Filament stay out of the Codex app's list. Your Codex settings,
  skills and rules come along, and the Codex app stays signed in as it is. If Filament uses the Codex app's sign-in
  today, choose **Sign in to a folder of its own…** in **Settings › Coding agents**.
- **Less of your plan goes on repeats.** After a refused message, a compaction or a change of model, an agent is no longer
  told again what it already has in front of it. Its task graph takes far less room, too.
- **Folding a chat at once always makes room.** An instant fold keeps the newest messages word for word, and a line for
  each older turn.
- **Your own messages stand out** in teal, so they are easy to find in a long chat.
- **Fewer questions about harmless commands.** Filament now sees that loops, `awk`, `sed` and the like only read, and
  on a Mac or Linux it reads Codex's commands the same way.
- **Finished threads fold away by themselves** after a minute. One that failed or waits for you keeps its line, and the
  agent that leads it is told when it fails.
- **Unread marks are right everywhere.** A chat that finishes is marked even with no window open, and the mark goes on
  every machine once you look at it on one.
- **A machine's chats stay listed while it is off.**
- **An overloaded machine is a small mark on the Machines button** now, not a card that keeps coming back.
- **A saved agent keeps the model on its card,** whatever the chat's other agents run on. A thread's agents follow the
  models picked in the chat that leads it.
- **An IDE that is closed says so,** with no more warnings in every chat.
- **The Made list has a Close.** Clearing it is in its menu.

### Fixed

- **A chat keeps the account you picked in it** after you make a Fallback order.
- **A chat keeps its effort and context window** when it falls back to another model.
- **Moving a project to another machine** no longer fails over its files' line endings, or while the other machine's disk
  is full for a moment.
- **A message on its way while its chat moves** is never lost, nor sent twice.
- **The line that says who took a chat over** no longer stays for the whole next turn.
- **Two files with the same name** can both be kept with a task.
- **Filament no longer slows down Git** when you have many worktrees.
- **Hiding a coding agent's models** could leave the list of chats empty until the next start.

## 0.9.98

This one makes all your computers one Filament: add a machine once and it is in every window, with the same settings
and the same memories. Update every machine you use it with; an older one cannot take part in a move. The console is
gone, and what you used it for is in the app.

### New

- **Your machines, added once.** Press **Add** in **Settings › Machines** on one, type the code on the other, and every
  machine of yours knows it. The page lists them all, with what each may do.
- **The left bar is the same on every machine.** Your chats, their order, their threads and what you folded look alike
  wherever you sit.
- **Reach home from anywhere.** Turn on **Settings › Machines › From anywhere** on the computer that stays at home.
  There is no account, no other program and no server between; only your own machines get in. It is off until you
  turn it on.
- **Machines stay awake while chats work,** and one that sleeps says so. **Wake it** wakes it over the home network.
- **The same settings, skills and agents on your machines.** Where two differ, **The same on your machines** asks you
  which to keep and writes over nothing. Folders, permissions and accounts stay each machine's own.
- **The same memories on your machines.** What one learned, the others know. A removed memory goes everywhere.
- **Git accounts.** Add a GitHub or GitLab account once, in **Settings › Git accounts**, and push, pull and pull
  requests work in every chat, agent and terminal, on all your machines. With several, each project uses the right one.
- **What fills a coding agent's window.** Press the context figure under the message box: its instructions, tools,
  messages, and each thing Filament put in, with what every compaction freed.
- **Requests and All settings are in the app.** **Requests** shows every model call as it happens, what it cost and why
  it failed. **All settings** has every setting there is, with a search. They show in **Developer mode**, the last
  switch in **Settings › General**, and so does the Feature board. While it is off, Filament also writes far less to
  its logs.
- **Usage for any range.** **Settings › Usage stats** takes a range you type or pick, to the minute, and can be
  narrowed to an account or a model. `filament usage` says the same in a terminal.
- **A thread led by one of your agents, in your own words.** Write *start a thread with @reviewer to go over the parser*
  and your agent starts a thread that runs as Reviewer, rather than a sub-agent.
- **An agent can replace Filament's default instructions.** The switch is on its card, under **How it thinks**. It is off
  unless you turn it on, and the one for every agent stays in **Settings › Experimental**.

### Better

- **Filament no longer stands still as a long reply ends.** That could hold every window for seconds. Long turns, and
  chats with many sub-agents, take much less memory.
- **Working** says what each agent does right now and for how long, with what waits for you on top.
- **The git card** says where your branch stands and against what, with the last commits and the ones not pushed yet.
- **Overview** shows this turn across the page and the chat turn by turn. Press a turn to go to it.
- **Spend** shows what your work costs at list price where a plan pays for it, and what the cache saved.
- **The top bar** fits any width without cutting anything off. What has no room moves into **⋯**.
- **Moving a chat uses Git** where the other machine has the project already, so only what differs is sent.
- **A chat on another machine has its whole menu,** as one here has.
- **New models stay out of a list you changed.** Choose each account's models on its row in **Settings › Coding
  agents**.
- **What a chat made and looked at** is listed over its message box.
- **A message that tags agents says it plainly:** *Your agent will use Astra and Neon*.
- **An agent's Good for** takes up to 1,000 characters, and the editor shows all of it. It is what your agent reads to
  decide whether to launch it.
- **The Skills page is about your skills.** Of Filament's own it lists only **filament-skill**, and so do the lists where
  you pick skills. It leads an agent to all the others when it needs one.
- **Undo on a turn's files is simpler.** It puts the files back and leaves the conversation. To go on from an earlier
  message, use **Fork at this turn**.

### Fixed

- **Spend no longer says $0.00** for work on a plan.
- **Adding a machine works in every window,** also where it was added in another one.
- **An action's links are no longer cut off** in a long turn.
- **The Threads list keeps its cards' look** with other panes open beside it.
- **Claude Code's own download counts as installed only once it is whole.**

### Gone

- **The console.** Its old links open the app. A few of its pages are commands now: `filament log`,
  `filament requests`, `filament routes try` and `filament memory backups`.
- **Things hardly anyone used:** rewinding a conversation, objecting to a step before it runs, **Second look** (a rule
  that asked for one now asks you), replaying a request against another model, **Model Backups** (use the **Fallback
  order**; fallbacks you wrote in a route still work), the **Run** pane, and coding agents borrowing Filament's tools in
  other apps.

## 0.9.97

This one is about working on several computers: a chat, and the project it works on, can move to another of your
machines while you stay where you are. Update every machine you want to use this with.

### New

- **Continue a chat on another machine.** In a chat's **⋯** menu, choose **Continue on another machine…** and pick
  one. The conversation goes with its threads, task graph and memories, and so does a copy of the project, your
  uncommitted work included. It needs no Git, so a large game project moves too: what can be made again, such as
  Unity's `Library` or `node_modules`, stays behind unless you tick it. Your project here isn't touched.
- **You stay where you are.** The chat keeps its one row in the left bar, with *on Studio* under its name. Press it and
  write as always; it runs over there.
- **Bring it home, or take it with you.** **Continue here…** brings a chat back into the project it left, with only
  what changed. It also brings any chat you left on another machine to the one you sit at. **Bring back changes…**
  fetches the changed files alone.
- **Just ask.** Write "continue this on my MacBook", or "…on a new branch". The agent offers the move on a card, and
  nothing goes until you press **Move**.
- **See how busy each machine is.** The machines menu now shows every machine's CPU, memory and disk, live, with its
  buttons right there. **Settings › Machines** and the move's own window show the same.
- **A word when a machine is overloaded.** While chats work on it, a card names the ones that take the most, each with
  **Move…**. Turn it off in **Settings › Machines**.
- **Chat view.** Type `/chat` to see the messages and the message box alone, and `/full` for all of Filament.
  **Settings › Appearance › Windows open on** picks which one a window starts with.
- **Filament's chat on your own website.** Your visitors can chat with an agent you choose, each in a space of their
  own. `filament embed` says how, and `filament embed example` writes a small site to try it with.
- **Packs.** Save a team of agents as a folder with `filament pack save`, and start any Filament with it.
- **Memory can know you across projects.** Off at first: **Settings › Memory › About you › Remember you across
  projects**.

### Better

- **Long chats load as you scroll.** No more buttons for earlier messages and earlier work.
- **An agent you pick works in the chat's own permission mode,** with every tool, as a plain model does. Its card's
  limits hold where another agent uses it.
- **More on an agent's card.** Search and tick its skills, choose how long its prompt cache is kept, and have it
  compacted while it rests between two tasks. Its own words can be its whole system prompt (**Settings ›
  Experimental**).
- **Less to read again after a compaction,** for every coding agent, with your rules kept word for word.
- **Your claude.ai and ChatGPT connectors stay out of coding agents' chats** until you switch them on, at **Agent
  account access** in the list of connectors. They took room in every chat.
- **A sub-agent follows its chat** when you change the chat's model or account.
- **The line count under the message box has a dot only while something is uncommitted.**
- **Stop can end a chat's sub-agents too:** `/set subagents.stopWithTurn true`.
- **"Picture 1" means the last picture you sent,** also when it came a message earlier.

### Fixed

- **Other chats open at once while several run.** In a browser, four busy chats could keep a fifth from opening.
- **A stopped or failed turn is counted once** in what you spent.
- **Connectors stay connected through a long turn,** and a connector's warning goes away once it answers again.
- **A lost connection no longer leaves a blank page.** It loads again by itself.
- **Changing the model again during a handover** no longer asks when you turned asking off.
- **"Check passed" lines stand at the step they belong to,** not in a pile at the end.

## 0.9.96

Three fixes on top of 0.9.95. If you skipped 0.9.95, read its part below too: you get all of it.

### Fixed

- **Every account has its own tab in the model picker again.** 0.9.95 first came out with all of a coding agent's
  accounts folded into one tab. A model picked on an account's tab runs on that account, also in a chat that uses the
  Fallback order, and there's no limit on how many accounts you add.
- **The speed gauge tells the truth.** Tokens a second now come from what the provider counted, with the thinking and
  file contents you don't see, averaged over the last minute of writing. Before, it guessed from the visible words and
  could show several times the real speed.
- **Update always takes you to the newest Filament.** Pressing **Update** looks again first, so a notice that has been
  there for hours no longer brings an older version and then asks you to update once more.

## 0.9.95

### New

- **One Fallback order for every chat.** Put your accounts and models in one list, and when one runs out Filament goes
  on with the next, in any chat. Open it from the model picker or **Library › Accounts & limits**. It keeps the chat's
  model where another account has it, never spends money you didn't allow, and can go back once your first choice has
  room again.
- **Filament on your phone.** A phone's or tablet's browser gets a layout of its own: your chats, one chat at a time,
  and a menu for everything beside it.
- **Link your computers in one place.** **Settings › Machines** shows which computer may use which, both ways, with
  the switches for each. **Link a machine** turns on what the connection needs as you go, and you can update Filament
  on another computer from yours.
- **Make and move threads yourself.** **New child thread…** in a chat's menu starts one, and dragging a chat onto
  another makes it that chat's thread. There's no limit on how many any more.
- **Claude Opus 5.6, and new Claude models on the day they launch.** Filament now installs the newest Claude Code
  itself, instead of waiting for the adapter to include it. A model name you type on a coding agent's card is asked
  for exactly, and the chat says so if the agent refuses it.
- **Start a coding agent's session afresh.** `/reset`, or **Reset** in the Context popover, starts a new session from
  Filament's copy of the chat. After a long break Filament does this by itself where it's cheaper than sending
  everything again (**Settings › Experimental › Start fresh after a cold cache**).
- **Give commands the variables they need.** Paste a key on the card an agent shows you, or in **Settings › Agent
  loop › Variables passed to commands**. It's stored encrypted and hidden wherever it would appear.
- **Get disk space back.** Chats now take a little under half the room. After updating, older ones are packed in the
  background; then press **Settings › Memory › The archive › Free disk space**.
- **Compact idle chats before their cache ends** (Experimental, off by default). A long chat you leave alone is
  compacted once, just before its prompt cache runs out, so coming back to it costs far less.

### Better

- **Switching model, agent or account takes the cheapest way that keeps the chat:** as it is when it's small, else a
  summary from the cache that's still warm, else a fold that calls no model. At most one paid summary, never wasted if
  you change a setting meanwhile.
- **Steps read in plain words.** A chat says what each command was for, names the files it touched, and says a failure
  once.
- **A sub-agent opens beside the chat** when you press its row, instead of unfolding a second copy inside it. Long
  chats stay light.
- **Filament is much easier on your disk and memory.** It reads far less of its archive while chats run, and lets go
  of a long turn as soon as it ends.
- **Sizes are right before a risky send.** With your own OpenAI or Anthropic key, Filament asks the provider to count a
  request that may not fit, for free. Everywhere else its own estimate is closer, with fewer needless "make room"
  cards.
- **Files the agent was working on come back after a compaction,** as much of them as fits, and it's told which
  changed since.
- **Less paid for on every request.** OpenAI's newest models keep Filament's instructions cached, and a check that just
  passed isn't run again while nothing changed.
- **Agents can read outside the chat's folder** in every mode. Key files and credentials still ask first, and stay
  closed in Read-only.
- **See and stop a check.** When Filament checks a finished plan, the chat says which check runs and for how long, with
  **Stop** beside it.
- **Every chat is in the left bar,** fifty of a project at a time, with one menu for a chat in the bar and at its top.
- **A move waits its turn.** Move a running or linked chat to another project, and Filament moves it as soon as the turn
  ends.
- **OpenCode and Gemini models show their real limits.**

### Fixed

- **Gemini 3 and later work past their first tool call** with your own API key.
- **A chat that looked almost empty but wasn't** is compacted in time. Some providers report only part of a request.
- **Long tool schemas on OpenAI models:** agents no longer fill in fields they didn't mean to, which had their calls
  refused.
- **A message sent while a compaction is written waits for it,** so the summary you paid for is used.
- **Messages typed just before a crash aren't lost,** and one sent from two windows is taken once.
- **Undo, Rewind and Apply touch only what they wrote:** a rename by letter case, a failed merge, and files Git ignores
  among them.
- **Overnight work goes on when an account runs out,** at its next reset or on the next account with room.
- **Codex keeps the turns it compacted on its own** when you switch away and back.
- **A pinned chat's threads stay under it,** and a chat keeps its model when an agent starts listing it under another
  name.
- **Settings are no longer lost** when a virus scanner or a backup holds a file as Filament saves it.
- **Dozens of fixes to workflows, routines, dashboards, plugins, skills, connectors and the browser pane.**

Older versions of Filament can't open the packed chats, so update all your computers that share a data folder.

## 0.9.94

### New

- **Several repositories in one project.** Open the parent folder of, say, a client and a server as one project, even
  when only the child folders are Git repositories. In **Works in › Repositories…**, pick the ones a task needs, and
  the chat and its helpers each get isolated copies of all of them, made, synced, applied and archived together.
  Review changes by repository in **Changes**, or use `filament repositories` from the command line.
- **Move a chat to another project.** Choose **Move to project…** in a chat's **⋯** menu, or drag it onto a project
  heading. Filament shows what moves with it (its folder, settings and memories) before it goes, and Undo brings it
  back.
- **No Project.** A plain new chat starts in **No Project**, first in the chooser, even while another project's chat
  is open.
- **Choose the order of your accounts.** In the model picker or the Library, set which of a coding agent's accounts
  Filament tries first, and which it may use as backups when one runs out mid-chat. Paid use stays off unless you
  allow it, for 15 minutes or an hour at a time, and a turn's preview shows the account it will run on.
- **Flows are now Workflows.** Ask for one with `/workflow` (`/flow` still works). Save a copy of a shipped workflow
  to change it.
- **Watch another machine's threads.** A thread started on another of your machines can be watched, and opened to
  take part, once that machine approves it. **Settings › Remote access › Machine map** shows your machines' links and
  what each one's agents may reach.
- **Chat events for other programs.** Grant one chat or project's events to a program you trust, in **Library ›
  Plugins & Connectors**, by polling, a live stream or a signed webhook.
- **Read instruction files, or not.** A new switch starts a chat without its project's instruction files (such as
  CLAUDE.md or AGENTS.md). It's on by default.
- **Sign in again where you are.** When a connector's sign-in fails, the chat offers to fix it on the spot.

### Better

- **Compaction keeps your prompt cache.** Making room in a long chat no longer rewrites what the agent already read.
  Filament folds older steps on its own where it can, makes at most one paid summary where it can't, and keeps the
  chat's instructions and tools cached through it.
- **Switching agents mid-chat carries everything.** A switch to another agent or model hands over the whole chat, the
  unanswered message included, with one paid summary at most, and says what it carried.
- **The context gauge reads the agent's real window.** It counts from the last compaction, an agent's own included,
  and shows the new figure as soon as a compaction ends.
- **When Filament's tools change, a coding agent's chat is asked.** A session that keeps the tool definitions it
  first read is asked before anything changes it, and **Send as it is** keeps it as it is.
- **The speed pill is steady.** It shows tokens per second averaged over the last minute, counting a coding agent's
  own model calls.
- **Chats on Anthropic models keep their prompt cache an hour** between messages by default. Claude Code chats follow
  Claude Code's own setting.
- **Tool results keep addresses whole.** A long result is cut between items, never through a path, an id or a link.
- **New memories reach chats already running,** once each, and every message carries the repository's Git status.
- **Codex helpers sign in on their own by default,** so their history stays apart from your Recents. Sharing your
  sign-in is your choice, and the first start of 0.9.94 offers the setup once.
- Search finds quoted phrases, terminal tabs cycle, and the sidebar folds.

### Fixed

- **Cleanup no longer follows Windows junctions.** Removing a copy or a checkout could empty the real folder behind a
  junction inside it.
- **Rewind and Undo put back exactly what changed:** another chat's edits stay out, and renames by case, executable
  files and hard links are handled.
- **Stop works the same from every button,** and a retry no longer replays work an interrupted turn already did.
- **Codex wakes and refused messages no longer lose a turn.**
- **A side question you stop just ends,** instead of coming back into the message box in red.
- **An unsent draft stays** when no account is free for Automatic.
- **An Apply's backup copies of your files are encrypted** like the rest of the archive.

## 0.9.93

### New

- **Filament is on JetBrains Marketplace.** The Filament plugin for IntelliJ IDEA, Rider, PyCharm, WebStorm and the
  other JetBrains IDEs (2026.3 or newer) is live: search for Filament in the IDE's **Settings › Plugins ›
  Marketplace**.
- **Run a chat as one of your agents.** The model picker has a new **Custom** tab with your agent cards. Pick one, at
  the start of a chat or in the middle of it, and the chat's agent works as that card, with its instructions, skills
  and models. What it may change still follows the chat's own permission mode.
- **Skills on agent cards.** Any card in **Library › Agents** can carry skills from your Library, as many as you like,
  each **In full** (read from the start) or **On demand** (loaded when it's needed). They go wherever the agent runs:
  as a sub-agent, a coding agent or an orchestrator.
- **Threads can run as your agents.** An orchestrator can start a thread that runs as one of your agent cards, on a
  branch of its own.

### Better

- **Long chats stay quick.** Opening and going on with a long chat is several times faster. Searching a long chat, or
  a coding agent's very long turn ending, no longer freezes Filament for seconds. Folded steps and edit cards hold
  nothing on the page until you open them.
- **Filament starts faster,** most of all the first start after Windows updates its virus definitions, which could
  take several seconds.
- **Memory is ready sooner for your first message.** It searches once for both the briefing and the related memories.
- **Your agent's role survives a compaction.** When an agent's conversation is compacted, an orchestrator's or a
  Custom agent's instructions, and the chat's **Read-only** mode, are given to it again straight away, not only with
  your next message.
- **Find starts at the newest match.** **Ctrl+F** in a chat starts at the bottom, and **Enter** steps up to older
  matches.
- **A chat that only reads stays that way until you say.** Letting a read-only orchestrator's card change things no
  longer frees its running chats by itself: you press to allow it.
- **Cursor is Grok Build / Cursor for good.** The old Cursor connection that 0.9.91 and 0.9.92 still kept is retired.
  Cursor runs on the **Grok Build / Cursor** card, and an old Cursor connection still in **Settings › Coding agents**
  says so on its card.

### Fixed

- **Done notes for your other chats.** While Filament's window is in front, a turn that ends in a chat you aren't
  looking at tells you again.
- **Sub-agents show their own effort.** A sub-agent's model no longer carries the main agent's effort in its name, as
  in "opus-xhigh at high".

## 0.9.92

### New

- **Filament in your JetBrains IDE.** A Filament plugin for IntelliJ IDEA, Rider, PyCharm, WebStorm and the other
  JetBrains IDEs (2026.3 or newer) is on its way to JetBrains Marketplace, and this release is the Filament it works
  with. Filament sits in the IDE's right bar, on the project you have open, and opens in full in an editor tab. Files
  open in the IDE's editor, changes in its diff viewer and terminals in its Terminal, and Filament wears the IDE's
  colours and fonts, light or dark. **Ask Filament** and **Fix with Filament** in the editor's right-click menu put the
  code you're looking at in Filament's message box. Your agents can also use the IDE's own tools, such as its
  inspections and refactors, if you let them.
- **Nothing else to install.** Where Filament isn't on the computer yet, the plugin installs it, runs it quietly behind
  the IDE and keeps it up to date. The IDE, the Filament app and your browser all share the same chats.
- **Moving up to the app is seamless.** Install the Filament app later and it takes over from the plugin's Filament,
  with every chat and setting kept. Work that is running finishes first.
- **Let your IDE in with one press.** While the Filament app runs, the IDE asks it once to let it answer for you. The
  app shows **Allow** with three numbers, and you press the one your IDE shows.

## 0.9.91

### New

- **Grok Build 2.0.** Filament works with xAI's new Grok Build 2.0, as well as 1.0. One card, **Grok Build / Cursor**,
  signs you in with your Cursor account and takes the place of the separate Cursor card. Your Cursor connections move
  over by themselves. Filament also shows how much of your Grok plan is left, and knows how much each Grok model can
  read at once.
- **A redesigned Library.** Skills, Plugins and Connectors each have a page of their own, with clearer cards. A
  **Where** button on each one says where it is on (every chat, a Space or a project) and lets you change one place
  without touching the others. **Show for** shows a list the way one Space or project sees it. Adding a skill, getting
  a plugin and adding a connector are now short, step-by-step sheets. The same controls are in Filament's command line.
- **One "Made" chip for everything a turn made.** Pages, pictures and artifacts are gathered in one chip on the turn,
  so nothing that scrolled up is missed. Press it to open any of them.
- **Routines can ask for your help.** A routine that runs into a problem now shows in **Needs you**, and stays there
  until a later run goes well.
- **Come and talk on Discord.** A small card at the foot of the left bar invites you to Filament's Discord. **Join** or
  **Don't show again**, and it goes for good.
- **Prices for the newest models:** Fable 5.2, Sonnet 5.5, Haiku 5.5 and the Mythos models. A model's prices open
  straight from **Spend**.

### Better

- **The chat stays still while work runs.** The end of the conversation no longer jumps as tools start and finish:
  each call joins its row quietly instead of flashing past, and a page the agent made stays where it was drawn.
- **Antigravity moves on when a quota runs out.** When Gemini says its quota is used up, a helper agent tries the next
  model on its list, and that account rests until its quota resets.
- **A model's refusal is said plainly.** A turn the model refuses now says so, rather than looking finished, and
  **Retry** asks again.
- **Fewer failed requests on the newest Claude models.** Requests that make the model use a tool now work on Fable 5.2,
  Mythos 5.2, Opus 5.5 and Sonnet 5.5.
- **Your unsaved work is kept safe.** Filament asks before you leave a skill with unsaved edits, and before a chat
  opens over a page with unsaved changes.
- **A tidier message box.** The buttons under the message box fold into icons as room runs out.

### Fixed

- The left bar's counts for Memory, Artifacts and Skills update as soon as they change.
- The **Fold now** button's label is no longer cut off, and a continued **Retry** shows in its own turn.
- Many small fixes to the Library's spacing, wording and keyboard use.
