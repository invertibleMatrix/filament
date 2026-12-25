---
name: filament-git
description: Load it when the person asks to sign in to GitHub or GitLab, when git or gh is refused or uses the wrong account, or about Settings › Git accounts. It covers adding an account, which one a repository uses, SSH addresses, gh, commit names, lending the logins to the person's other machines, and `filament git`.
---

# Git accounts

The person's accounts at GitHub and GitLab, signed in to once inside Filament. Everything Filament starts uses them:
your shell, background commands, sub-agents, coding agents, terminals, hooks, Filament's own fetches and pushes, and
pull requests. Git and `gh` run outside Filament keep the logins they had. With no account here, git and `gh` use what
this computer has, as before. MCP servers are given none of them, nor are the chats of a website's visitors and of
another person's agents.

## In five lines

1. You run `git push`, `git clone https://…` and `gh pr create` as always, with no token and no login step. Git asks
   Filament for the login of the repository it talks to.
2. You need no login, and are shown none: one a command prints is hidden in what you read (`[the git login of mak at
   github.com hidden]`). Never print one on purpose (`gh auth token`, `git credential fill`), put one in an address, a file or a command
   line, or ask for one in the chat.
3. The person signs in: in Settings › **Git accounts** › **Add an account…**, or `filament git add` in a terminal.
4. One account answers for a repository and stands. Refused, it is said so; another is never tried, which would push as
   somebody else.
5. Look first: `filament git` lists the accounts and says which one this folder's repository uses, and why.

## Which account a repository uses

The first of these that holds:

1. The one picked for that repository: Settings › Git accounts › **This project** › **Account**, or
   `filament git use <account>` in its folder.
2. The one its address names (`https://mak@github.com/…`), or none where that is no account here.
3. The one whose login is the repository's owner (`github.com/mak/tool` → `mak`).
4. One whose organisations or groups hold that owner. They are read when the account is added and when it is checked.
5. The default of that host: the first added there, or the one set by **Make default** on its ⋯.

One picked that is gone is replaced by no other: git says so until the person picks again.

`gh` uses the account of the folder's repository, too, by a settings folder of Filament's own (`GH_CONFIG_DIR`). It
does not see what the person set with `gh auth login` elsewhere. Do not run `gh auth login` or `gh auth switch` in your
shell: pick the account as above.

**Commit names**: a name set in git, for the computer or the repository, always stands. Only where git has none does a
commit get the account's name and address.

**Coding agents other than Claude Code and Codex** run one shell for many folders. In it git still gets each repository's
own account, but `gh` works as GitHub's default account and a commit gets no name of the account's. Run the command by
Filament's `background_command` instead, which has both.

## Adding one

- **A login this computer has**: the dialog lists what `gh` and git hold here (**This computer has** › **Add**).
  `filament git found` lists them; `filament git add [<host>] --here` takes one.
- **A token**: GitHub, GitLab, or **Another host** (a GitLab or a GitHub Enterprise of the person's own). The dialog
  links to the host's page with the needed rights ticked: `repo`, `read:org`, `workflow` and `gist` at GitHub, `api`
  and `write_repository` at GitLab. In a terminal, `filament git add [<host>]` takes it typed as stars;
  `--key-stdin` takes it piped in. A token on the command line is refused.
- **GitHub's own page**, with a short code: **Sign in with GitHub**, or `filament git add --sign-in`. It shows only in
  a Filament that is registered at GitHub.

You may run `filament git found` and, when the person asked for it, `filament git add <host> --here`. A token is theirs
to type: say where, and wait.

## An SSH address

A repository whose address says SSH (`git@github.com:…`) is left alone: git pushes and pulls with this computer's key,
and only `gh` and pull requests use the account. **Go over https with this account**, on the project's card, or
`filament git https on` in its folder, makes what Filament starts go by https with the account; the address in the
repository stays as it is. The address must end in `.git`, or it would take in every repository whose name begins the
same. Offer it when a push fails for want of a key. Do not change the remote yourself.

## On the person's other machines

**Lend them these accounts** is on by default: git on another machine of theirs, one added as their own, asks the
machine that has the account each time it needs a login. The account is listed there as **Lent by** that machine.

- The lending machine must be awake. If it is not, git there says whose login it is and which machine gave none.
- git keeps nothing there. `gh` works by a file, so its Filament keeps one login for it while it runs.
- A server the person rents is never lent one. Add an account on it, best with a token made for that server alone.
- **Stop lending to** a machine, or `filament git lend <machine> off`; all of them, `filament git lend off`. A lost
  machine: remove it (skill **filament-remote-access**) and end the token at its host.

## When git is refused

| What you see | What it is |
| --- | --- |
| `Filament: github.com no longer takes mak's login …`, and **Sign in again…** on the page | The host ended the login. The person signs in again; pushes by it wait until then |
| `Filament: the account picked for … is not here any more` | It was removed, or the machine that lent it lends it no more: `filament git use <account>`, or `--by-owner`, as the person says |
| `Filament: … is none of your git accounts` | The address names a user (`https://name@…`) with no account here: add it, or take the name out of the address |
| `403`, "permission denied to …" | The account may not write there. `filament git` says which one was used; pick another with `filament git use <account>` if the person says so |
| "repository not found" on a private one | Often the wrong account, or a token without `repo`. `filament git check <account>` reads its rights and organisations again |
| "resource protected by organization SAML" | The person lets the token into the organisation on GitHub's tokens page (**Configure SSO**) |
| "refusing to allow … to create or update workflow" | The token lacks `workflow`: the person makes another |
| `Permission denied (publickey)` | An SSH address: see *An SSH address* |
| An organisation joined lately is not known | `filament git check <account>` |

A coding agent other than Claude Code and Codex that was already running when the first account was added has the logins
from its next start: a new chat, or its next turn after it closed.

## Commands

| Command | Does |
| --- | --- |
| `filament git [--folder <path>]` | The accounts, the folder's repository, the machines they are lent to |
| `filament git found` | Logins `gh` and git have here that Filament does not |
| `filament git add [<host>] [--here \| --sign-in \| --key-stdin] [--kind github\|gitlab]` | Adds one |
| `filament git use <account>`, `filament git use --by-owner` | For this folder's repository alone |
| `filament git https on`, `off` | An SSH address gone over https |
| `filament git default <account>`, `check`, `label`, `remove` | One account |
| `filament git lend [<machine>] on`, `off` | The person's other machines |

Each takes `--json` and, for a machine this command line is connected to, `--machine <name>`. An account is named by its
login, its label, or `host/login`. **Remove…** makes Filament forget a login; a token stays good until the person ends it
at its host.
