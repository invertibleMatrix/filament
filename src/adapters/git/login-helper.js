// @ts-check
// What git runs for a login at GitHub or GitLab in a program Filament started (core/git-logins.js `loginSettings`): git
// writes what it asks on the input — the host, the repository's path, a user where the address names one — and reads a
// user and a password from the output. The answer is Filament's, asked over a pipe only this user can write to
// (login-door.js), whose name stands in the file named on the command line: git says a helper's command whole when it
// is told to stop, so nothing secret is on it. No login, git is told to stop (`quit`), with why on the error output:
// it would ask at a terminal nobody watches, or for a user this account is not. Node's own modules alone: it starts
// once an ask, from the app's folder.
import { readFileSync } from "node:fs";
import net from "node:net";

/** How long Filament may take: it may ask the host for a login made anew, or another of the person's machines. */
const ASK_MS = 40_000;

/** @param {string} text @returns {Record<string, string>} */
const read = (text) => Object.fromEntries(text.split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/\r$/, "")]).filter(([k]) => k));

/** @param {string} at @param {object} ask @returns {Promise<any>} */
const asked = (at, ask) =>
  new Promise((resolve, reject) => {
    const s = net.connect(at);
    let said = "";
    s.setEncoding("utf8").setTimeout(ASK_MS, () => s.destroy(new Error("it did not answer")));
    s.on("connect", () => s.write(`${JSON.stringify(ask)}\n`));
    s.on("data", (d) => void (said += d));
    s.on("error", reject);
    s.on("close", () => {
      try {
        resolve(JSON.parse(said));
      } catch {
        reject(new Error("it did not answer"));
      }
    });
  });

const [file, op] = process.argv.slice(2);
if (op === "get" || op === "erase") {
  let input = "";
  for await (const d of process.stdin.setEncoding("utf8")) input += d;
  const { protocol, host, path, username, password } = read(input);
  /** @type {any} */
  let got = null;
  let why = "";
  try {
    got = await asked(JSON.parse(readFileSync(file, "utf8")).at, { op, protocol, host, path, username, ...(op === "erase" ? { password } : {}) });
  } catch (/** @type {any} */ e) {
    why = `Filament, which holds the login for ${host}, could not be asked (${e?.code || e?.message || e}). Does it run?`;
  }
  if (op === "get") {
    if (got?.password) process.stdout.write(`username=${got.username}\npassword=${got.password}\n`);
    else {
      process.stderr.write(`Filament: ${got?.why || why || `no login for ${host}`}\n`);
      process.stdout.write("quit=1\n");
    }
  }
}
