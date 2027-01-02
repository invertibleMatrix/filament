---
name: filament-remote-access
description: Load it when the person asks to reach Filament from elsewhere, to pair a machine, phone or browser, to sign a device out, or why one cannot get in. It covers reaching a Filament from another machine, a phone or a browser: pairing with a code or a link (`filament pair`, `filament connect`, `filament open`), the person's own machines (one added once for all of them, a lost one removed), the ways in (local network, Tailscale, from anywhere through the home's router, an SSH tunnel) and their switches, the network certificate, devices with their scopes and expiry, signing one out, and the owner key with Programs on this computer.
---

# Reaching Filament from elsewhere

Once paired, the person's chats across machines (the desk, moving a chat, Run on, how loaded each machine is): the
skill **filament-machines**. Agents, commands and models there, and what each machine may do on another: the skill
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

- **On the machine being reached**: Settings › Machines › **Add** › **A phone or a browser** (**Do everything I can** or
  **Only look**), or **A computer with Filament**: the code shows at once. Or `filament pair [--view]`, run on that
  machine (never with `--machine`). While the Filament app runs, `filament pair` is refused: the app makes the code.
- The code reads `XXXX-XXXX`. Five wrong guesses from one address, or 20 from anywhere, within 5 minutes lock pairing
  for 5 minutes. A code made earlier and still open is said in that sheet, with **Close it**.
- The Filament app on a phone scans the same code. Paired with full access, it offers the person's other machines in the
  same sheet for ten minutes and pairs with them with no code each (**Pair all**); later, pair the phone again. Signed out
  on one of them, it is out on all.
- Each way in gets its own link with a QR code: the tailnet one (`https://<machine>.<tailnet>.ts.net/ui/pair.html#code=…`,
  no warning on a phone) and the network one (`https://<ip>:20343/ui/pair.html#code=…&fp=…`, a certificate warning
  first: compare its SHA-256 fingerprint with the one shown).
- **On the other side**: open the link in a browser; or `filament connect <link>`, or
  `filament connect <address> <code> [--fingerprint <SHA-256>] [--name <this device>]` (`--code <code>` names the code
  as a flag); or in the desktop app, Settings › Machines › **Add** › **A computer with Filament** › **Enter a code…** (paste the link, or the address and
  code, **Continue**, **Pair**). A machine reached only over SSH is added as `ssh://host`, with no code.
- `filament connect` keeps the token in `remotes.json` of this machine's data folder, never says it, and trusts only
  the certificate the link names. An address with no scheme is https, except a loopback one (an SSH tunnel), which is
  http. Plain http from another machine never carries a code or a token. Then any command goes there with
  `--machine <name>`: `filament status --machine Studio`.
- **This computer's own browser**: `filament open [--no-open]` pairs it at `filament-<12 hex>.localhost`.
  Safari cannot open that name: use Chrome, Firefox, Edge or the app. While the app runs, the tray's **Open in
  browser** does it.

## The person's own machines, added once

A machine added on one of the person's machines is every other's, with no code typed again. After **Pair**, the app's
sheet asks what the machine is: **One of my machines** (each opens the others, and their agents may work there), **A
server I rent, or share** (theirs open it; it opens none and learns only their names) or **Only this computer opens
it**. One already in the window: **Add to your machines…** on its details.

- **Settings › Machines**, on each one's details: **Shut out here…** (this computer alone; **Let it in again** undoes it)
  and **Remove…** (all of theirs, for good; it comes back only with new keys). **Leave your machines…**, on this
  computer's own, takes it out before it is sold.
- **Lost or stolen**: remove it soon, from any of theirs, as **Lost or stolen**; the machines only it brought are
  ticked to go too, since whoever has it can add one. A machine that is off hears of it when
  it next meets one that knows, and lets the lost one in until then. Then check what it could reach: sign out its
  coding agents, change the providers' keys it held, take back its access to repositories. Filament cannot do those.
- From a shell where no app runs: `filament machines add <link> --mine` or `--rented`, `machines remove <machine>
  [--lost]`, `machines shut-out|let-in <machine>`, `machines leave` (where no other was on to hear it, it names them: remove this one there). A lost one that brought others needs
  `--with-brought` (they go too) or `--keep-brought`: ask which. While the app runs they are refused: say where the
  button is. `filament connect <machine>` connects this command line to one of theirs with no code.
- Never guess between `--mine` and `--rented`: ask. A machine others can run programs on is `--rented`.
- "It does not show on my other computer": it comes by itself once the two reach each other. Its details say why not
  (**Not in this window yet**, or **Did not answer**); an older Filament there needs updating first.
- "Your other machines do not know the key…": the key kept here could not be opened any more. Add one of theirs again
  here (**Add again…** on its details); until then nothing is removed from here.

## Ways in

Filament listens on this computer alone at first (`127.0.0.1` and `[::1]`, port 20300). Model endpoints, MCP and hooks
stay there whatever is switched on.

| Way | Switch (Settings › Machines) and setting path | What it needs |
| --- | --- | --- |
| Local network | **On my network** · `server.lan.enabled` (**Port** `server.lan.port`, 20343) | Windows: the **Windows Firewall** row's **Allow** (an administrator prompt; a Public network made Private first). Mac: Allow at macOS's prompt. Linux: open the TCP port (ufw, firewalld). |
| Tailscale | **Over Tailscale** · `server.tailscale.serve`; **My own login** · `server.tailscale.trustOwnLogin` | Tailscale installed and signed in, MagicDNS and HTTPS on in the tailnet's DNS page; on Linux maybe `sudo tailscale set --operator=$USER`. Trusted login lets the person's own tailnet login in unpaired; others still pair. |
| From anywhere | **From anywhere** · `server.link.enabled` (**Port outside** `server.link.outsidePort`, 0 for one Filament picks; **Port here** `server.link.port`, 20348; **Name outside** `server.link.name`) | On the machine that stays at home alone, for the person's **own machines** only (never a browser, a phone or a rented server). A router that opens ports by itself (UPnP), or a port forwarded by hand to **Port here**; Windows: the row's **Allow**. |
| SSH tunnel | nothing to switch | `ssh -L 20300:127.0.0.1:20300 you@machine`, then `http://127.0.0.1:20300` (pair with `filament open --no-open` there). Every program on the client can use the tunnel's port. |

- The network certificate (**Certificate**, with its fingerprint and addresses) is self-signed, lasts 825 days and
  renews itself with the same key, so paired devices carry on. **New key…** beside it makes everyone paired over the
  network pair again.
- The desk tries this computer, then the home network, then the tailnet, then an SSH tunnel, then an internet address,
  then the line from anywhere, and moves back to a better way after 30 s idle.
- **From anywhere** opens one port on the home's router, handed to a process that says nothing to any caller but the
  person's own machines, each known by a secret and its key; no server of anyone's is between. Its row says what is
  wrong: no router that opens ports, a second router in front, an address the provider shares between homes (then:
  Tailscale). "None has come in from outside yet" means it was not tried from outside so far. Turning it on is the
  person's press: say where the switch is.
- A home whose address changed while a machine is away is found by its **Name outside**: a dynamic DNS name the router
  (ASUS, TP-Link and others give one free) or a service such as DuckDNS keeps up to date; the row says where the name
  leads when that is not this home. With none, the two meet again by another way first: with Tailscale on, by itself.
- `filament settings get server.lan.enabled` reads a switch; `filament status --json` says `network`, `tailnet` and `anywhere`.
  Setting one from a shell is refused while the app runs: tell the person the switch's place.
- A new machine with nothing installed: Settings › Machines › **Add** › **A server without Filament** (skill **filament-servers**).

## The Machines page

**Settings › Machines** lists every machine and device, and shows the one picked beside the list; **Map** shows the same
with their links. The tailnet name, address and QR code stay hidden until **Show**. Where nothing reaches this computer
yet, the code's sheet says so and turns the network, the tailnet or Windows Firewall on in place.

A phone or tablet's browser shows the chats list, then one chat (**←** back, **⋮** for the panes).
The Filament app for a phone has the Inbox, the chats of every paired machine and the chat with its composer side by side,
and the chat's plan, agents, changes, files, browser and terminal behind its top right button. Its own **Settings** pair it.
Once a phone asks to hear of this computer's chats, **Your phones** › **Notifications** on this computer's page takes the
push key of the person's Apple membership (**Add the key…**, then **Change…** or **Remove**): a secret, so the person
chooses its file there themselves. Their other machines take it from this one.

The round arrow asks the paired machines now. Pick one to switch what it may do here and what this one may do there, or
to unlink it.
Run `filament desk map --json` locally for saved desktop links and incoming permissions without contacting peers.

## Chats others may watch

The owner of a machine running a remote thread can approve a request in **Settings** › **Machines** › **Chats others may watch**.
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
- Settings › Machines lists the machines and, under **Browsers and command lines**, the rest; the one picked says what
  it may do, when and where it was last here, and when it ends.
- `filament devices [list | revoke <device> | rename <device> <name>]` (by name or id; `--json` gives `expiresAt`).
- A person's device expires after **90 days unused**; each use resets it. An agents' device never expires.
- **Sign it out…** stops its token at once and closes its terminal and live view; a machine's **Unlink…** signs out its
  app and its agents. **This device** › **Sign out…** signs a browser out; `filament disconnect <machine>` signs
  this command line's own device out of a machine and forgets it (an agents' device goes by **Unlink…** on that
  machine, or **Forget…** here while it does not answer); `filament machines [--json]` lists those it is connected to, the
  agents' devices kept here, and which are the person's own.

## The owner key, and Programs on this computer

- Each start writes `owner.key` into the data folder (this account alone reads it) and removes it on stop. The
  `filament` command line, the desktop app and Filament's own calls send it; app windows carry a session instead.
- **Programs on this computer** (`server.loopbackTrust`): **Owner key** (`token`, the default) lets in only callers
  that hold the key; **Any** (`legacy`) lets every program and account on this computer in. The row names the programs
  that called without it, and `filament doctor` warns on `legacy`. Only this
  computer changes it, and while the app runs only its window.
- Without the key a program gets 403 from the admin API, and the harness sends a browser to the pairing page.

## The same on the person's machines

- **Memories** (`server.same.memories`, on): their rules and decisions, and what was learned in each project, go between
  the person's own machines, straight and by their keys, never to a server they rent. The row says where they are the
  same and which machine is behind: **filament-memory**.
- **Settings, skills and agents** (`server.same.settings`, on): how Filament and its agents behave, the skills they made
  or cloned, their saved agents. A change on any machine is the change on all; so is a deletion. Folders, ports, keys,
  models, limits, connectors and what agents may do without asking (an orchestrator's workers too) stay each machine's.
- What was set differently before two machines met is written over on neither: `filament machines same` lists it, and the
  person picks whose stands there (**Keep**, or **Use** on a machine's line) or by `machines same use <what> --here | --from <machine>`.
  Ask them which: never pick for them.

## Staying awake

- **Stay awake while chats work** (`server.awake`): a machine asleep runs nothing, so each holds itself awake while
  chats work on it: `power` (plugged in, the default), `always` (on battery too, down to 20%) or `off`. Held until 5
  minutes after the last turn, sub-agent, copy or command another machine's agent runs there; never for a chat that
  waits for the person, a terminal of theirs, or a background command past its first 2 hours. The screen still goes
  dark; a closed lid, or the person, still puts it to sleep.
- One whose app runs tells the others as it goes to sleep: its line says **Asleep**. **Wake it** on its details, or
  `filament machines wake <machine>` (it says whether it woke), sends a call on the network they share. It needs one of
  theirs that is on there, and an adapter set to wake it; one shut down, or alone on another network, cannot be woken.

## Common problems

- **A certificate warning**: compare the SHA-256 fingerprint with **Certificate** under Settings › Machines › **On my network** there; a
  different one means something else answered.
- **The network way fails on Windows**: the network is Public: make it Private, then **Allow**.
- **Signed out after a while**: 90 days unused; pair again.
- **Locked out of pairing**: five minutes after the wrong codes.
- **A changed host key over SSH**: check it, then `ssh-keygen -R <host>`.
- **`filament pair` refused**: the app runs there; make the code in its Settings › Machines › **Add**.
- **A program gets 403 here**: it calls without the owner key; **Programs on this computer** names it.

## Commands

| Command | Reads only? |
| --- | --- |
| `filament machines [--load] [--json]`, `filament devices [list] [--json]`, `filament status --machine <name>` | yes |
| `filament pair [--view]` (on the machine reached; refused while its app runs) | no |
| `filament connect <link>` · `filament connect <address> <code> [--code <code>] [--fingerprint <SHA-256>] [--name <this device>]` | no |
| `filament machines add <link or machine> --mine\|--rented`, `machines remove <machine> [--lost] [--with-brought\|--keep-brought]`, `machines shut-out\|let-in <machine>`, `machines leave` (refused while the app runs) | no |
| `filament machines wake <machine>` | no |
| `filament machines same [--json]` | yes |
| `filament machines same use <what>\|--all --here\|--from <machine>` | no |
| `filament connect <one of your machines>` (no code; refused while the app runs) | no |
| `filament disconnect <machine>`, `filament devices revoke <device>`, `filament devices rename <device> <name>` | no |
| `filament open [--no-open]` (pairs this computer's browser) | no |
| any command with `--machine <name>` or `--url <address>` (or `FILAMENT_MACHINE`): run on that machine's Filament | as the command |

Reads only is not runs unasked: of these, your shell runs only `filament status` unasked, and only with `--json` or
`--help` as flags. `machines`, `devices` and `--machine` ask the person first, as every command outside that list does
(skill **filament-setup**).
