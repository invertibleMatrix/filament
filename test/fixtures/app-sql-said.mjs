// Loaded ahead of an app's SQL process (services/app-sql-child.js, by `--import`) in test/app-sql.test.js: each word it
// sends Filament, once written to the pipe, is said by a file in its temporary folder (TEMP, the app's own) — `ready`
// for its word that it is ready, `answered-<id>` for a statement's answer — so a test that holds Filament's own thread
// knows the word waits there unread.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const send = process.send?.bind(process);
if (send)
  process.send = (/** @type {any} */ m) =>
    send(m, () => writeFileSync(join(String(process.env.TEMP || process.env.TMPDIR), m?.ready === true ? "ready" : `answered-${m?.id}`), ""));
