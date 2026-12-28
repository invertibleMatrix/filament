// One command for "is the phone app sound": `npm run check` for all of it, `npm run check -- chats` for the tests in
// test/chats. It installs what is missing, then checks the types and runs the tests as Android and as iOS, side by side.
// The connection (`transport`) is native: its Android core runs as plain Java, which takes a JDK 17 or newer and no phone.
// With no area named it also bundles the app for both and compiles it for Hermes, which reads less JavaScript than Node.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const areas = process.argv.slice(2);

/** Runs one command and says it whole once it ends, so two at once do not mix their lines. */
function run(what, command) {
  const began = Date.now();
  return new Promise((done) => {
    let said = "";
    const child = spawn(command, { cwd: here, shell: true, env: { ...process.env, EXPO_NO_TELEMETRY: "1", CI: "1" } });
    for (const out of [child.stdout, child.stderr]) out.on("data", (chunk) => (said += chunk));
    child.on("close", (code) => {
      const line = `${code ? "FAILED" : "ok"}  ${what}, ${Math.round((Date.now() - began) / 1000)} s`;
      console.log(code ? `\n${said.trim()}\n\n${line}` : line);
      done(code === 0);
    });
  });
}

for (const area of areas)
  if (!/^[\w/-]+$/.test(area) || !existsSync(join(here, "test", area))) {
    console.error(`No tests in test/${area}`);
    process.exit(1);
  }

// npm leaves this file behind each install: older than the lockfile, what is installed is not what is asked for.
const installed = join(here, "node_modules", ".package-lock.json");
if (!existsSync(installed) || statSync(installed).mtimeMs < statSync(join(here, "package-lock.json")).mtimeMs)
  if (!(await run("Install", "npm ci --no-audit --no-fund"))) process.exit(1);

const native = "transport";
const paths = areas.filter((area) => area !== native).map((area) => `test/${area}/`);
const gradle = join("node_modules", "@react-native", "gradle-plugin", process.platform === "win32" ? "gradlew.bat" : "gradlew");
const out = areas.length ? null : mkdtempSync(join(tmpdir(), "filament-phone-"));
const parts = [
  run("Types", "npx tsc --noEmit"),
  ...(areas.length && !paths.length ? [] : ["android", "ios"]).map((system) =>
    run(`Tests on ${system}`, `npx jest --no-watchman --maxWorkers=25% --preset=jest-expo/${system} ${paths.join(" ")}`)),
  ...(!areas.length || areas.includes(native) ? [run("Connection on Java", `${gradle} -p test/${native}/jvm --project-cache-dir node_modules/.cache/transport-gradle --console=plain test`)] : []),
  ...(out ? [run("Bundles for Hermes", `npx expo export --platform android --platform ios --output-dir "${out}"`)] : []),
];
const good = (await Promise.all(parts)).every(Boolean);
if (out) rmSync(out, { recursive: true, force: true });
process.exit(good ? 0 : 1);
