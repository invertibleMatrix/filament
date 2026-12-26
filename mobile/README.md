# Filament on a phone

The Android and iPhone app: React Native and Expo in TypeScript, with a Kotlin
and Swift module for the connection. It is being rebuilt to the design in
[`design/`](design/index.html), Android first.

Keep this folder in a full checkout. The app reads the desktop's own rules and
words out of `../src/ui`, and its tests use `../test`.

| Folder | What it holds |
| --- | --- |
| `design/` | The approved design, as a page to open in a browser |
| `modules/filament-transport/` | The connection: pinned certificates and the device's key, which JavaScript never sees |
| `src/look/` | Colors, fonts, icons and maker marks. Icons and marks are the desktop's own files |
| `src/connection/` | What a phone may do to a chat, and how it knows that it was done |
| `src/model/` | What a computer's answers mean |

## Check it

Node 22.13 or newer, from this folder:

```sh
npm run check            # types, the tests on both systems, both bundles
npm run check -- look    # types, and the tests in test/look alone
npm run web              # the sample chats in a browser: for layout, not for feel
```

`npm run test:host` also needs the packages of the folder above. It runs a
Filament of its own on scratch data, never yours.

[Android](docs/android.md) and [iOS](docs/ios.md) say how to build.
