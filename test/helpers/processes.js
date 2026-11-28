// @ts-check
// The processes running now, for a test to wait on, as Windows' own table lists them (proc-tree.js) — not WMI's, which
// a loaded machine stalls past a test's wait (t-wmi-stop). Read only: nothing here is stopped.
import { windowsTable } from "../../src/adapters/tools/proc-tree.js";

/** Every process now, with its command line. @returns {Promise<import("../../src/adapters/tools/proc-tree.js").Proc[]>} */
export async function processesNow() {
  const t = await windowsTable({ waitMs: 30_000, commandLines: true });
  if (!t.procs) throw new Error(`Windows' process table could not be read (${t.why})`);
  return t.procs;
}

/**
 * The processes whose command line carries `marker`, PowerShell's left out: a test's PowerShell command carries the
 * marker in its own, around the program it runs. @param {string} marker
 * @returns {Promise<{ pid: number, name: string }[]>}
 */
export async function runningWith(marker) {
  return (await processesNow()).filter((p) => p.commandLine?.includes(marker) && !/^(powershell|pwsh)\.exe$/i.test(p.name)).map((p) => ({ pid: p.pid, name: p.name }));
}
