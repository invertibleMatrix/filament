# Filament on a phone

The Android and iPhone app: React Native and Expo in TypeScript, with a Kotlin
and Swift module for the connection. It follows the design in
[`design/`](design/index.html).

Keep this folder in a full checkout. The app reads the desktop's own rules and
words out of `../src/ui`, a plain helper out of `../src/core`, and its tests use
`../test`.

| Folder | What it holds |
| --- | --- |
| `design/` | The approved design, as a page to open in a browser |
| `modules/filament-transport/` | The connection: pinned certificates and each machine's token, which JavaScript never sees. `index.ts` says what it does; its `core/` folders need no phone |
| `src/wire/` | One live line to each machine over that connection: what is on screen is followed, a line that breaks comes back by itself, and each machine hears which chat the person has before them |
| `src/store/` | What the phone knows between one start and the next: every machine's chats as its feed says them, the newest pages of the chats opened last, and in a file of its own what the person wrote. `opened.ts` has the open chat where a feed leaves it out, and `said.ts` what a page asked of a machine, while the app runs |
| `src/machines/` | Pairing with a computer by the code it shows, and the machines this phone is paired with: where each answers, how it stands, how loaded it is, forgetting it |
| `src/chats/` | The left bar: every machine's chats as one list, by the desktop's own rules. `gather.ts` makes its facts of the feeds, `lines.ts` its lines of those, `Rows.tsx` draws a line. What did not move stays the same object through all three, so a chat's next step draws one row |
| `src/chat/` | The open chat: what was said, from its end up, what is written now, and a new chat's first page |
| `src/composer/` | The desktop's composer: the box, its bar and strip, and the sheets that pick a model, an effort, a mode |
| `src/panes/` | What stands beside the chat: its plan, agents and threads, changes, files, browser, terminal, and the artifacts |
| `src/notes/` | The phone told of a chat while the app is out of sight. The connection's own side shows and answers it |
| `src/move/`, `src/parts/` | The row of pages and how it slides, where a screen reader goes; and the buttons, lists, sheets and menus every page is made of |
| `src/acts/` | What the person does to a chat or a project from a list. `acts.ts` does it on the machine that has it, `changes.ts` shows it at once and puts it back where it came to nothing, `doing.tsx` and the sheets ask what must be asked first. A call whose answer was lost is made again only where doing it twice is the same as once |
| `src/asks/` | What waits on the person, as they see and answer it: a yes to a command or a change, questions, a plan, a link, a secret, sub-agents held for a yes, tasks to run side by side. `ask.ts` and `offer.ts` read it, `waiting.ts` says what waits in a chat. The chat shows it over its composer (`AskDock.tsx`) and the Inbox in its cards, and a card gives no yes to what it could not show whole |
| `src/inbox/` | What waits for the person on every machine, and what is done and not read. `gather.ts` makes its cards of what `src/chats/` gathered, and `Inbox.tsx` keeps them still under a finger |
| `src/around/` | The pages round the chats, over every machine at once: search, how much of each plan is left, the Library, and the settings, this phone's own and each machine's as far as a phone may change them. What a phone that only looks is refused, a page says is shown on the computer |
| `src/sample/` | Made-up machines with chats at work, for a browser and for trying the app without a computer |
| `src/look/` | Colors, fonts, icons and maker marks. Icons and marks are the desktop's own files |
| `src/words/` | An answer from its Markdown, while it is written too. `Answer` is the only file that knows the library that draws it |

## Check it

Node 22.13 or newer, from this folder:

```sh
npm run check            # types, the tests on both systems, both bundles
npm run check -- look    # types, and the tests in test/look alone
npm run check -- wire machines store   # types, and the lines, the pairing and the store against a Filament of their own
npm run check -- transport   # types, and the connection's Android core on Java
npm run web              # made-up machines in a browser: for layout, not for feel. `?alone`: none paired yet
```

`npm ci` runs `scripts/after-install.mjs`, which readies that library: its code
colors are fetched there, so the first install needs the network.

The tests of the connection and its lines need the packages of the folder above,
and the Android core Java 17. They talk to a test machine and to a Filament of
their own on scratch data, never yours. `node test/transport/swift.mjs` asks the same of the iPhone's core, on a Mac.

[Android](docs/android.md) and [iOS](docs/ios.md) say how to build. Built with
`EXPO_PUBLIC_SAMPLES=1` set, the app has those made-up machines and none of yours:
five hundred chats to judge its motion by.
