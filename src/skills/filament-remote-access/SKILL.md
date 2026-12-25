---
name: filament-remote-access
description: Load it when the person asks to reach Filament from elsewhere, to pair a machine, phone or browser, to sign a device out, or why one cannot get in. It covers reaching a Filament from another machine, a phone or a browser: pairing with a code or a link (`filament pair`, `filament connect`, `filament open`), the person's own machines (one added once for all of them, a lost one removed), the ways in (local network, Tailscale, an SSH tunnel) and their switches, the network certificate, devices with their scopes and expiry, signing one out, and the owner key with Programs on this computer.
---

# Reaching Filament from elsewhere

Once paired, the person's chats across machines (the desk, moving a chat, Run on, how loaded each machine is): the
skill **filament-machines**. Agents, commands and models there, and the grants on each machine's card: the skill
**filament-remote-agents**. A server, a cloud VM, a Windows host or a Mac with no one at
it, set up, kept running and updated: the skill **filament-servers**.

## In five lines

1. One Filament per computer holds that computer's projects, keys, sign-ins and chats. Another machine's app, browser
   or command line only shows and drives it: a chat, its agents and its terminal stay where that Filament runs.
2. Pairing makes a **device**: a code good for 5 minutes and one claim, made on the machine being reached.
3. While the desktop app runs, Filament refuses pairing codes and loosened settings from a shell (they need the app's
   own press). Say where the switch is; never try to work around the refusal.
4. Never print, copy or pass on the owner key (`owner.key`), a device token or a pairing code, and never put one on a
   command line or in an environment variable.
5. Pair, revoke, forget and sign out only when the person asked for that very thing.

## Pairing

- **On the machine being reached**: Settings › Remote access › **Pair with a code**, its **New code** row: **Full** or
  **View-only**, then **Make a code**. Or `filament pair [--view]`, run on that machine (never with `--machine`). While
  the Filament app runs, `filament pair` is refused: the code is made in the app.
- The code reads `XXXX-XXXX`. Five wrong guesses from one address, or 20 from anywhere, within 5 minutes lock pairing
  for 5 minutes. **Codes open** lists codes made elsewhere, with **Close it**.
- Each way in gets its own link with a QR code: the tailnet one (`https://<machine>.<tailnet>.ts.net/ui/pair.html#code=…`,
  no warning on a phone) and the network one (`https://<ip>:20343/ui/pair.html#code=…&fp=…`, a certificate warning
  first: compare its SHA-256 fingerprint with the one shown).
- **On the other side**: open the link in a browser; or `filament connect <link>`, or
  `filament connect <address> <code> [--fingerprint <SHA-256>] [--name <this device>]` (`--code <code>` names the code
  as a flag); or in the desktop app, Settings › Remote access › **Add a machine…** (paste the link, or the address and
  code, **Continue**, **Pair**). A machine reached only over SSH is added as `ssh://host`, with no code.
- `filament connect` keeps the token in `remotes.json` of this machine's data folder, never says it, and trusts only
  the certificate the link names. An address with no scheme is https, except a loopback one (an SSH tunnel), which is
  http. Plain http from another machine never carries a code or a token. Then any command goes there with
  `--machine <name>`: `filament status --machine Studio`.
- **This computer's own browser**: `filament open [console] [--no-open]` pairs it at `filament-<12 hex>.localhost`.
  Safari cannot open that name: use Chrome, Firefox, Edge or the app. While the app runs, the tray's **Open in
  browser** does it.
- **This machine** on the page says the name another machine shows for it as it pairs.

## The person's own machines, added once

A machine added on one of the person's machines is every other's, with no code typed again. After **Pair**, the app's
sheet asks what the machine is: **One of my machines** (each opens the others, and their agents may work there), **A
server I rent, or share** (theirs open it; it opens none and learns only their names) or **Only this computer opens
it**. One already in the window: **Add to your machines…** on its card.

- **Settings › Remote access**, on each card: **Shut out here…** (this computer alone; **Let it in again** undoes it)
  and **Remove…** (all of theirs, for good; it comes back only with new keys). **Leave your machines** takes this
  computer out, before it is sold.
- **Lost or stolen**: remove it soon, from any of theirs, as **Lost or stolen**; the machines only it brought are
  ticked to go too, since whoever has it can add one. A machine that is off hears of it when
  it next meets one that knows, and lets the lost one in until then. Then check what it could reach: sign out its
  coding agents, change the providers' keys it held, take back its access to repositories. Filament cannot do those.
- From a shell where no app runs: `filament machines add <link> --mine` or `--rented`, `machines remove <machine>
  [--lost]`, `machines shut-out|let-in <machine>`, `machines leave`. A lost one that brought others needs
  `--with-brought` (they go too) or `--keep-brought`: ask which. While the app runs they are refused: say where the
  button is. `filament connect <machine>` connects this command line to one of theirs with no code.
- Never guess between `--mine` and `--rented`: ask. A machine others can run programs on is `--rented`.
- "It does not show on my other computer": it comes by itself once the two reach each other. Its card says why not
  (**Not in this window yet**, or **Did not answer**); an older Filament there needs updating first.
- "Your other machines do not know the key…": the key kept here could not be opened any more. Add one of theirs again
  here (**Add again…** on its card); until then nothing is removed from here.

## Ways in

Filament listens on this computer alone at first (`127.0.0.1` and `[::1]`, port 20300). Model endpoints, MCP and hooks
stay there whatever is switched on.

| Way | Switch (Settings › Remote access) and setting path | What it needs |
| --- | --- | --- |
| Local network | **Reach this machine on my network** · `server.lan.enabled` (**Port** `server.lan.port`, 20343) | Windows: the **Windows Firewall** row's **Allow** (an administrator prompt; a Public network made Private first). Mac: Allow at macOS's prompt. Linux: open the TCP port (ufw, firewalld). |
| Tailscale | **Share on my tailnet** · `server.tailscale.serve`; **Trust my own tailnet login** · `server.tailscale.trustOwnLogin` | Tailscale installed and signed in, MagicDNS and HTTPS on in the tailnet's DNS page; on Linux maybe `sudo tailscale set --operator=$USER`. Trusted login lets the person's own tailnet login in unpaired; others still pair. |
| SSH tunnel | nothing to switch | `ssh -L 20300:127.0.0.1:20300 you@machine`, then `http://127.0.0.1:20300` (pair with `filament open --no-open` there). Every program on the client can use the tunnel's port. |

- The network certificate (**Certificate**, with its fingerprint and addresses) is self-signed, lasts 825 days and
  renews itself with the same key, so paired devices carry on. **Certificate key** › **New key…** makes everyone
  paired over the network pair again.
- The desk tries this computer, then the home network, then the tailnet, then an SSH tunnel, then an internet address,
  and moves back to a better way after 30 s idle.
- `filament settings get server.lan.enabled` reads a switch; `filament status --json` says `network` and `tailnet`.
  Setting one from a shell is refused while the app runs: tell the person the switch's place.
- A new machine with nothing installed: Settings › Remote access › **Set up over SSH…** (skill **filament-servers**).

## Machine map

**Settings › Machines** (Remote access's **Map and list**) shows incoming and outgoing links. **Add a machine** makes
a code here or takes one from the other computer. The tailnet name, address and QR code stay hidden until **Show** on either settings page.
Where nothing reaches this computer yet, the code's sheet says so and turns the network, the tailnet or Windows
Firewall on in place.

A phone or tablet's browser shows the chats list, then one chat (**←** back, **⋮** for the panes).

**Refresh** there checks the paired machines now. Select one to switch what it may do here, to open its settings for
the other direction, or to unlink it.
Run `filament desk map --json` locally for saved desktop links and incoming permissions without contacting peers.

## Thread views

The owner of a machine running a remote thread can approve a request in **Settings** › **Remote access** › **Thread views**.
Check the thread, the requesting device and the machine it connects through. **Allow 15 minutes** shares the thread’s
messages and replies. **Deny** declines a request and **End view** stops an active view. Access ends on restart.
Both full and view-only devices paired with the machine that started the thread can ask. Each device, including
the CLI, needs its own approval. See **filament-threads** for the commands.

## Devices

- Scopes: **Full** (drives as the person), **View-only** (reads alone), an **agents' device** (another machine's
  agents, never paired by a code; skill **filament-remote-agents**), and a browser on this computer paired by
  `filament open`.
- A View-only device's page offers no button that writes, the Library's included. What is set still shows (a row's
  words, a tick, a field), and the page refuses a change to it in its own words. A device made view-only while its page
  is open loses those buttons at once.
- Settings › Remote access lists **Machines** (a card each) and **Browsers and command lines**; each device line says
  its kind, scope, when and where last seen, and its expiry.
- `filament devices [list | revoke <device> | rename <device> <name>]` (by name or id; `--json` gives `expiresAt`).
- A person's device expires after **90 days unused**; each use resets it. An agents' device never expires.
- **Revoke** stops its token at once and closes its terminal and live view; on a machine's card it also signs out that
  machine's app and agents. **This device** › **Sign out** signs a browser out; `filament disconnect <machine>` signs
  this command line's own device out of a machine and forgets it (an agents' device goes by **Revoke** on that
  machine, or **Forget** while it does not answer); `filament machines [--json]` lists those it is connected to, the
  agents' devices kept here, and which are the person's own.

## The owner key, and Programs on this computer

- Each start writes `owner.key` into the data folder (this account alone reads it) and removes it on stop. The
  `filament` command line, the desktop app and Filament's own calls send it; app windows carry a session instead.
- **Programs on this computer** (`server.loopbackTrust`): **Owner key** (`token`, the default) lets in only callers
  that hold the key; **Any program** (`legacy`) lets every program and account on this computer in. **Calls without
  the owner key** names the programs that called without it, and `filament doctor` warns on `legacy`. Only this
  computer changes it, and while the app runs only its window.
- Without the key a program gets 403 from the admin API, and the harness sends a browser to the pairing page.

## Common problems

- **A certificate warning**: compare the SHA-256 fingerprint with Settings › Remote access › **Certificate** there; a
  different one means something else answered.
- **The network way fails on Windows**: the network is Public: make it Private, then **Allow**.
- **Signed out after a while**: 90 days unused; pair again.
- **Locked out of pairing**: five minutes after the wrong codes.
- **A changed host key over SSH**: check it, then `ssh-keygen -R <host>`.
- **`filament pair` refused**: the app runs there; make the code in its Settings › Remote access.
- **A program gets 403 here**: it calls without the owner key; **Calls without the owner key** names it.

## Commands

| Command | Reads only? |
| --- | --- |
| `filament machines [--load] [--json]`, `filament devices [list] [--json]`, `filament status --machine <name>` | yes |
| `filament pair [--view]` (on the machine reached; refused while its app runs) | no |
| `filament connect <link>` · `filament connect <address> <code> [--code <code>] [--fingerprint <SHA-256>] [--name <this device>]` | no |
| `filament machines add <link or machine> --mine\|--rented`, `machines remove <machine> [--lost] [--with-brought\|--keep-brought]`, `machines shut-out\|let-in <machine>`, `machines leave` (refused while the app runs) | no |
| `filament connect <one of your machines>` (no code; refused while the app runs) | no |
| `filament disconnect <machine>`, `filament devices revoke <device>`, `filament devices rename <device> <name>` | no |
| `filament open [console] [--no-open]` (pairs this computer's browser) | no |
| any command with `--machine <name>` or `--url <address>` (or `FILAMENT_MACHINE`): run on that machine's Filament | as the command |

Reads only is not runs unasked: of these, your shell runs only `filament status` unasked, and only with `--json` or
`--help` as flags. `machines`, `devices` and `--machine` ask the person first, as every command outside that list does
(skill **filament-setup**).
