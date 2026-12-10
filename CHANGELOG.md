# What's new in Filament

Each release, in plain words: what you can do now, what works better, and what was fixed. The newest comes first.
Every release's notes on GitHub start with its part of this page.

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
