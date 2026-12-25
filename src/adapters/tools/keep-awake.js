// @ts-check
// How this machine is kept from going to sleep by itself while chats work on it (services/awake.js says when), and what
// it runs on: one program for as long as it is held, asked of the system in its own way — a power request of Windows',
// caffeinate on a Mac, systemd's and GNOME's inhibitors on Linux. The program ends with Filament, however that ends, and
// the system lets go as it does. Only sleep for want of use is held off: the screen goes dark and locks as ever, and a
// closed lid or a person who asks for it still puts the machine to sleep.
import { execFile, spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

/** What the system names as what holds it awake: `powercfg /requests`, `pmset -g assertions`, `systemd-inhibit --list`. */
export const WORDS = "Chats are working in Filament";
/** How long a program has to say what the machine runs on. */
const POWER_WAIT_MS = 5000;

/**
 * Windows' part, compiled into the process table's helper (proc-tree.js): `Hold` asks for the system and waits for
 * Filament's process to end; `Power` prints whether it is plugged in (0, 1, or 255 not known), its battery's flags (128
 * none) and what is left of it in % (255 not known).
 */
export const AWAKE = String.raw`
public static class FilamentAwake {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Reason {
    public uint version, flags;
    [MarshalAs(UnmanagedType.LPWStr)] public string words;
    public IntPtr rest, more;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct Status {
    public byte plugged, battery, percent, saver;
    public int left, full;
  }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr PowerCreateRequest(ref Reason reason);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool PowerSetRequest(IntPtr request, int type);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetSystemPowerStatus(out Status status);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint ms);

  static void Check(bool ok) {
    if (!ok) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
  }

  public static int Hold(int parentPid, string words) {
    IntPtr parent = OpenProcess(0x00100000, false, parentPid); // SYNCHRONIZE
    Check(parent != IntPtr.Zero);
    Reason reason = new Reason();
    reason.flags = 1; // POWER_REQUEST_CONTEXT_SIMPLE_STRING
    reason.words = words;
    IntPtr request = PowerCreateRequest(ref reason);
    Check(request != new IntPtr(-1));
    Check(PowerSetRequest(request, 1)); // PowerRequestSystemRequired: the screen is not asked for
    WaitForSingleObject(parent, 0xffffffff);
    return 0;
  }

  public static string Power() {
    Status status;
    Check(GetSystemPowerStatus(out status));
    return status.plugged + " " + status.battery + " " + status.percent;
  }
}
`;

/** @typedef {import("../../core/ports.js").Power} Power */
/** @typedef {import("../../core/ports.js").HeldAwake} Held */

/** @type {Power} */
const UNSAID = Object.freeze({ plugged: null, battery: null });
/** A share in %, or null for anything else. @param {unknown} v */
const share = (v) => (/^\d+$/.test(String(v ?? "").trim()) && Number(v) <= 100 ? Number(v) : null);

/** `Power`'s line, read. @param {string | null} out @returns {Power} */
export function windowsPower(out) {
  const m = /(?:^|\n)(\d+) (\d+) (\d+)\s*$/.exec(out ?? "");
  if (!m) return UNSAID;
  const none = m[2] !== "255" && (Number(m[2]) & 128) !== 0;
  return { plugged: m[1] === "1" ? true : m[1] === "0" ? false : none ? true : null, battery: none ? null : share(m[3]) };
}

/** `pmset -g batt`, read: a Mac with no battery draws from AC Power and lists none. @param {string | null} out @returns {Power} */
export function macPower(out) {
  const from = /drawing from '([^']+)'/.exec(out ?? "")?.[1];
  return { plugged: from ? from === "AC Power" : null, battery: share(/InternalBattery[^\t]*\t(\d+)%/.exec(out ?? "")?.[1]) };
}

/**
 * A Linux's supplies (/sys/class/power_supply), read: a mouse's or a headset's battery is of its own (`scope`). Plugged
 * in is what a charger that is online says; with none that says so, a battery that does not discharge.
 * @param {readonly { type: string, scope: string, online: string, status: string, capacity: string }[]} supplies @returns {Power}
 */
export function linuxPower(supplies) {
  const batteries = supplies.filter((s) => s.type === "Battery" && s.scope !== "Device");
  if (!batteries.length) return { plugged: true, battery: null };
  const left = batteries.flatMap((s) => share(s.capacity) ?? []);
  return {
    plugged: supplies.some((s) => s.type !== "Battery" && s.online === "1") || !batteries.some((s) => s.status === "Discharging"),
    battery: left.length ? Math.round(left.reduce((a, b) => a + b, 0) / left.length) : null,
  };
}

/** @param {string} root */
async function linuxSupplies(root) {
  const names = await readdir(root).catch(() => /** @type {string[]} */ ([]));
  const said = (/** @type {string} */ name, /** @type {string} */ of) => readFile(join(root, name, of), "utf8").then((s) => s.trim(), () => "");
  return Promise.all(names.map(async (n) => {
    const [type, scope, online, status, capacity] = await Promise.all(["type", "scope", "online", "status", "capacity"].map((of) => said(n, of)));
    return { type, scope, online, status, capacity };
  }));
}

/** What a program prints; null where it could not run. @param {string} file @param {string[]} args @returns {Promise<string | null>} */
const printed = (file, args) =>
  new Promise((done) => {
    try {
      execFile(file, args, { timeout: POWER_WAIT_MS, windowsHide: true }, (e, stdout) => done(e ? null : String(stdout)));
    } catch {
      done(null);
    }
  });

/**
 * @param {{ helper?: () => Promise<string | null>, platform?: string, pid?: number, run?: typeof printed, start?: typeof spawn, supplies?: string }} [o]
 *   `helper`: Windows' helper, by its file, null while it cannot be had (proc-tree.js `helperFor`)
 */
export function createKeepAwake({ helper = async () => null, platform = process.platform, pid = process.pid, run = printed, start = spawn, supplies = "/sys/class/power_supply" } = {}) {
  /** The programs that hold it, each enough by itself. @returns {Promise<{ file: string, args: string[] }[]>} */
  const programs = async () => {
    if (platform === "win32") {
      const file = await helper();
      return file ? [{ file, args: ["awake", String(pid), WORDS] }] : [];
    }
    if (platform === "darwin") return [{ file: "/usr/bin/caffeinate", args: ["-i", "-w", String(pid)] }];
    // Each holds while `cat` reads, which ends as Filament does: its end of the pipe closes. GNOME puts a computer to
    // sleep by its own session's word, not by systemd's.
    if (platform === "linux")
      return [
        { file: "systemd-inhibit", args: ["--what=idle", "--mode=block", "--who=Filament", `--why=${WORDS}`, "cat"] },
        { file: "gnome-session-inhibit", args: ["--inhibit", "suspend", "--app-id", "Filament", "--reason", WORDS, "cat"] },
      ];
    return [];
  };
  return {
    /** @returns {Promise<Power>} */
    async power() {
      if (platform === "win32") {
        const file = await helper();
        return file ? windowsPower(await run(file, ["power"])) : UNSAID;
      }
      if (platform === "darwin") return macPower(await run("/usr/bin/pmset", ["-g", "batt"]));
      return platform === "linux" ? linuxPower(await linuxSupplies(supplies)) : UNSAID;
    },
    /** Asks the system to stay awake from now until `release`. @returns {Promise<Held>} */
    async hold() {
      const kids = (await programs()).map(({ file, args }) => {
        /** @type {Promise<string>} */
        let over;
        /** @type {import("node:child_process").ChildProcess | null} */
        let child = null;
        try {
          const c = (child = start(file, args, { stdio: ["pipe", "ignore", "ignore"], windowsHide: true }));
          c.stdin?.on("error", () => {});
          over = new Promise((done) => {
            c.once("error", (e) => done(e.message));
            c.once("exit", (code, signal) => done(`${file} ended (${signal ?? code})`));
          });
        } catch (e) {
          over = Promise.resolve(e instanceof Error ? e.message : String(e));
        }
        return { child, over };
      });
      return {
        over: kids.length ? Promise.all(kids.map((k) => k.over)).then((why) => why.join("; ")) : Promise.resolve("this system has no such program"),
        release() {
          for (const { child } of kids) {
            child?.stdin?.end();
            child?.kill();
          }
        },
      };
    },
  };
}
/** @typedef {ReturnType<typeof createKeepAwake>} KeepAwake */
