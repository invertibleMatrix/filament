// @ts-check
// How long Filament's stop (src/server.js `stop`) takes at most, and how long whoever asked for it waits before it ends
// what is left of Filament: the desktop app's supervisor (desktop/lib/supervisor.js END_WAIT_MS) and the service's
// runner (src/cli/service.js). A wait shorter than the stop cuts it with Filament's process: on Windows a background
// command whose stop was under way then lived on, its Git Bash launcher ended and the bash it started not (11-27).
// Plain constants, which the desktop app reads too.

/** How long the stop waits for the turns in flight before it cuts them (its `drainMs`). */
export const DRAIN_MS = 20_000;

/**
 * How long a background command's stop takes at most (adapters/tools/shell.js STOP_MS): on Windows its passes through
 * what Git Bash forked, then its last tree's end; elsewhere a moment. One idle takes this machine about 2.3 s, one of a
 * command that forked 40 sleeps about 2.4 s, one of a loop that forked as fast as it could about 3.5 s (12-02); the
 * rest is a loaded machine's.
 */
export const SHELL_STOP_MS = 40_000;

/**
 * How long a Filament asked to stop is waited for to end before what is left of it is ended. Its stop at worst: the
 * drain, a sign-in's stop (3 s), its cut turns' ends (kill-tree.js KILL_MS, 12 s), its background commands'
 * (SHELL_STOP_MS), seven more parts of 3 s each, memory's engine's stop (12 s), its doors' 4 s and the ends still under
 * way at its close (KILL_MS) — some 125 s on Windows, some 85 s elsewhere —, with room to spare.
 */
export const STOP_WAIT_MS = 140_000;
