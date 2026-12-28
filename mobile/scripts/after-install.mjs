// What react-native-enriched-markdown needs after `npm install`, which runs this. Its version is pinned in package.json:
// where a new one no longer has what is changed here, this fails and says so.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const app = fileURLToPath(new URL("..", import.meta.url));
const library = join(app, "node_modules", "react-native-enriched-markdown");

// It hides what stands between two `||` until it is pressed. In an answer they are the "or" of some code, or an empty
// cell of a table.
const parser = join(library, "cpp", "parser", "MD4CParser.cpp");
const HIDES = "ENRMRKD_FLAG_NOHTMLSPANS | ENRMRKD_FLAG_SPOILERS;";
const SHOWS = "ENRMRKD_FLAG_NOHTMLSPANS;";
const source = readFileSync(parser, "utf8");
if (source.split(HIDES).length === 2) writeFileSync(parser, source.replace(HIDES, SHOWS));
else if (source.split(SHOWS).length !== 2) throw new Error(`No line to change in ${parser}: read how it takes "||" now`);

// Its install fetches the grammars that color code. On Windows it takes the first `tar` it finds, and Git's reads C: as
// another computer: Windows' own does it, in a folder it may write in.
const fetched = () => existsSync(join(library, "cpp", "highlight", "vendor", "grammars", ".stamp"));
if (process.platform === "win32" && !fetched()) {
  const { LOCALAPPDATA = tmpdir(), SystemRoot = "C:\\Windows", PATH = "" } = process.env;
  const temp = join(LOCALAPPDATA, "Temp");
  spawnSync(process.execPath, [join(library, "postinstall.mjs")], {
    stdio: "inherit",
    env: { ...process.env, INIT_CWD: app, TMP: temp, TEMP: temp, PATH: `${join(SystemRoot, "System32")};${PATH}` },
  });
}
if (!fetched()) console.warn("The grammars that color code were not fetched. The Android build will ask for them.");
