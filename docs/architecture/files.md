# File operations

Shared by services and adapters. Cleanup must inspect links before opening directories, including the starting
path. Git may remove a worktree record only after its working folder is gone.

| File | Purpose |
| --- | --- |
| `files/codex-home.js` | Codex's folders: `personalCodexHome` (the one its app and command line use), `rolloutOf` (a thread's file), `bringRollout` (a thread and those it was forked from copied into another folder as it is opened there, the original untouched) and `carryCodexHome` (the person's settings, instructions and hooks copied where they changed, skills, prompts, rules, agents and plugins linked; never a sign-in). |
| `files/copy-tree.js` | `copyTreeSync` requires each caller to skip links, preserve them as links or copy internal targets as plain files. A filter also applies to resolved paths. The destination must be new or empty. |
| `files/owner-only.js` | Folders and files only the person's own account opens, by mode on macOS and Linux: `makeOwnerOnly(dir)`, `closeToOthers({ folders, files })`. The memory folder and its backups. |
| `files/plain-path.js` | `plainPath` checks the path before a copy or a sweep. `checkParent` verifies queued deletions still reach the same physical parent. `spelledOnDisk` says whether a name stands on disk as spelled, where the disk ignores case. `oneName` says whether a file has no other name a write would change, and `gitMode` the bits git's execute bit asks, for a rewind and a set alike. |
| `files/replace-file.js` | `replaceFileSync` puts a finished temporary file in the place of the one it replaces. On Windows it tries again for 300 ms while another program holds either (`whileHeldSync`, a read too). Every store's write ends with it, or with `replaceFile` off the thread, so both ask `mayWrite` first. |
| `files/write-fence.js` | Whether this process may still write its data folder: `fenceWrites(ask)` sets what `mayWrite` asks, which throws in words once another machine has the folder (services/lease.js). With none set, as in any Filament not started under a machine number, it lets every write through and `keepName`, which flushes the folder a rename is in, does nothing. |
| `files/remove-tree.js` | `removeTree` and `removeTreeSync` unlink junctions and symlinks without traversing them. Async retries wait at most delayMs × tries × (tries + 1) / 2 in total. Sync cleanup takes one pass. `tryRemoveTree` and `tryRemoveTreeSync` report failure for deferred cleanup. `removeFileSync` and `removeEmptyDirSync` never recurse. |

Resolve the physical parent of the named tree once. A junction above it, a short name or a mapped drive can
be part of the user's layout. For files under a managed directory, check the directory itself and the path
below it with `plainPath(path, root)`. With one argument it checks the named entry alone. Each sweep handles
one entry at a time so a file held by another process can wait until the next sweep.

Use async removal in async callers, including plugin and marketplace downloads, skill imports, browser profile
cleanup and backup rotation. Synchronous APIs such as artifact deletion still take a single pass. The checks
around a walk detect changed paths but cannot lock a directory against another process replacing it.

Before reusing a checkout, `guardCheckout` inspects the index and the incoming tree for links where Git could
write or delete files. Sparse expansion checks the paths coming into scope. If a worktree removal stops after
the rename, listing worktrees checks the sibling `.NAME.filament-removing-UUID` against Git's record. It
reports the surviving folder and keeps its contents available for recovery.

The source check in `test/ratchets.test.js` catches direct calls it recognizes. It misses deletes in spawned
programs and commands assembled in template literals such as `git worktree remove ${p}`. Review those paths
and exercise them against a real checkout on Windows.
