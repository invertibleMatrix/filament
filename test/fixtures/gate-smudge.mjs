// A smudge filter that holds a copy's checkout at its file until a gate opens (side-offer.test.js): git runs it in the
// copy it checks out, which names it. As that checkout reaches it, it writes <marks>/<the copy's name>, saying whether
// the checkout before it had ended then (`kept`: the file its time is kept in, worktree.js `keepCheckout`, written as
// a checkout ends and before the next one's turn); then it waits for <marks>/open and hands git the file as it came.
//   node gate-smudge.mjs <marks> <kept>
import { existsSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [marks, kept] = process.argv.slice(2);
/** @type {Buffer[]} */
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
writeFileSync(join(marks, basename(process.cwd())), JSON.stringify({ before: existsSync(kept) }));
while (!existsSync(join(marks, "open"))) await sleep(20);
process.stdout.write(Buffer.concat(chunks));
