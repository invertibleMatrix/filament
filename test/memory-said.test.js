// @ts-check
// What recall quotes of a past session's turn (said.js, F5): the sentence that holds the most of what was searched for,
// whole, or nothing — never a window of words cut through a path, a link's target, a JSON string or a command, which a
// word inside them matched (the owner's of 12-02: "Words from past sessions" held seven such fragments that told the
// reader nothing).
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./fixtures/memory-world.mjs";
import { readsAsSentence, saidSentence, sentencesOf } from "../src/services/memory/said.js";

// The owner's turns, as their briefing quoted them: an answer listing the files it wrote, and a permission card's data.
const LINKS = [
  "The schemas are dumped here:",
  "* [`tasks.json`](file:///C:/Users/dev/.gemini/antigravity-acp/mcp/filament/tasks.json)",
  "* [`envelope.json`](file:///C:/Users/dev/.gemini/antigravity-acp/mcp/filament/envelope.json)",
].join("\n");
const CARD = '{"title":"May I call mcp__antigravity-acp__other with `{\\"arguments\\":{\\"query\\":\\"antigravity tools\\"}}`?","kind":"other"}';

// (fails before: yes — said.js is new; recall quoted the index's window of words around the hit)
test("a turn whose searched words stand only in paths, links, commands or data says nothing: no sentence", () => {
  assert.equal(saidSentence(LINKS, "antigravity acp mcp filament tasks"), "");
  assert.equal(saidSentence(CARD, "antigravity acp mcp tools"), "");
  assert.equal(saidSentence("```sh\nnpx antigravity-acp --mcp filament\n```", "antigravity acp mcp"), "", "a fenced block");
  assert.equal(saidSentence("| antigravity | acp | mcp | ok |", "antigravity acp mcp"), "", "a table's row");
  assert.deepEqual(sentencesOf(LINKS), ["The schemas are dumped here:"], "a list of links holds no sentence; the line before it holds none of the words searched");
});

test("the sentence that holds the most of the searched words is quoted whole, its markdown marker set aside", () => {
  const text = [
    "## Where things stand",
    "- Antigravity hides MCP tools because its budget across all servers' schemas drops the biggest ones.",
    "I checked the quota bars too. The ACP mock agent speaks Antigravity's modes, and its MCP tools load through Filament's door.",
    "* [`tasks.json`](file:///C:/Users/dev/.gemini/antigravity-acp/mcp/filament/tasks.json)",
  ].join("\n");
  assert.equal(saidSentence(text, "antigravity acp mcp tools"), "The ACP mock agent speaks Antigravity's modes, and its MCP tools load through Filament's door.");
  assert.equal(saidSentence(text, "quota bars"), "I checked the quota bars too.");
  // A sentence that names a path among its words is a sentence: the path is what was said.
  assert.equal(saidSentence("I saved the schemas to C:/Users/dev/.gemini/antigravity-acp/mcp/filament/ for you.", "antigravity filament"), "I saved the schemas to C:/Users/dev/.gemini/antigravity-acp/mcp/filament/ for you.");
});

test("a long sentence is cut around its first searched word, at spaces, each cut end marked", () => {
  const long = `${"The release pipeline runs every check we have on each of the three systems, ".repeat(4)}and the signing step needs the SignPath certificate before the installer is built, ${"which takes a while on the hosted runners ".repeat(3)}today.`;
  const got = saidSentence(long, "signpath certificate", 120);
  assert.ok(got.length <= 120, got);
  assert.match(got, /^…\S.*SignPath certificate.*\S…$/);
  assert.ok(long.includes(got.slice(1, -1)), "cut at spaces, the words between as they stand");
});

test("any script: a sentence in a script written without spaces is one, by its pairs of characters", () => {
  assert.equal(saidSentence("本番へのリリースは金曜日です。テストは全部通りました。", "リリース 金曜日"), "本番へのリリースは金曜日です。");
});

// (fails before: yes — a long sentence was cut at spaces alone: one with none was cut from its start, and the searched
// word, past the cut, was lost)
test("a long sentence in a script written without spaces is cut around its searched word, between its characters", () => {
  const long = `${"本番環境のリリース作業では全部の確認を三つのシステムで順番に実行して".repeat(4)}署名証明書が必要になる前にインストーラーを作ります。`;
  const got = saidSentence(long, "署名証明書", 60);
  assert.ok(got.length <= 60, got);
  assert.match(got, /^….*署名証明書/);
  assert.ok(long.includes(got.slice(1).replace(/…$/, "")), "the characters between as they stand");
});

// (fails before: yes — cut at spaces alone, the searched word was lost; and cut around the first pair the search shares
// with the sentence, ั้ of an earlier ทั้ง, it would be lost still)
test("a long sentence in Thai is cut around where it holds the searched word, never between a letter and its mark", () => {
  const long = `${"ทีมของเราตรวจสอบทุกอย่างบนเครื่องทั้งสามระบบก่อนที่จะปล่อยเวอร์ชันใหม่ทุกครั้ง".repeat(3)}ใบรับรองการลงนามต้องพร้อมก่อนสร้างตัวติดตั้งเสมอ`;
  for (let max = 30; max < 120; max++) {
    const got = saidSentence(long, "ตัวติดตั้ง", max);
    assert.ok(got.includes("ตัวติดตั้ง") && got.length <= max, `${max}: ${got}`);
    const inner = got.replace(/^…/, "").replace(/…$/, "");
    const at = long.indexOf(inner);
    assert.ok(at >= 0, `${max}: the characters between as they stand: ${got}`);
    assert.ok(!/\p{M}/u.test(long[at]) && !/\p{M}/u.test(long[at + inner.length] || ""), `${max}: a mark kept with its letter: ${got}`);
  }
});

/** Half of a character past the first 65,536, its other half cut away. */
const PARTED = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// (fails before: yes — such a character counted twice against the letters, so a sentence of them read as none)
test("a sentence in characters past the first 65,536 reads as one, and a cut never parts one", () => {
  const rare = `${"𠮷𩸽𡈽𡌛𡑮𡢽𠮟𡚴𡸴𣇄".repeat(4)}の𤸎𤸷を${"𥒎𥔎𥝱𥧄𥶡𦫿𦹀𧃴𧚄𨉷".repeat(4)}です。`;
  assert.ok(readsAsSentence(rare));
  for (const max of [40, 41, 42, 43]) {
    const got = saidSentence(rare, "𤸎𤸷", max);
    assert.ok(got.includes("𤸎𤸷") && got.length <= max, got);
    assert.doesNotMatch(got, PARTED);
  }
});

// (fails before: yes — the briefing's "Words from past sessions" quoted `turn 1: …[antigravity-acp]/[mcp]/[filament]/…`
// from a list of links, matched on a word inside a path, and the sentence that said it cut and bracketed)
test("recall quotes a past session's sentence that says it, and leaves out a turn whose words stand only in paths and data", () =>
  world({}, async (w) => {
    // Each its own past session: a search quotes one turn of a session, its best.
    const schemas = (await w.session("agy-schemas").send("dump the tool schemas", { reply: LINKS })).prep.chain;
    const card = (await w.session("agy-card").send(CARD, { reply: "Done." })).prep.chain;
    await w.session("agy-quota").send("and the quota bars?", { reply: "Antigravity reads its quota bars from cloudcode-pa, which the ACP agent authenticates to." });
    const { seen } = await w.session("now").send("fix how Antigravity shows its ACP quota bars and MCP tools");
    const words = /^Words from past sessions \(quotes, not checked facts\):\n((?:- [^\n]*\n?)*)/m.exec(seen)?.[1].trim().split("\n") || [];
    assert.ok(words.length > 0, seen);
    for (const line of words) {
      assert.doesNotMatch(line, /\[(?:antigravity|acp|mcp|filament|tasks|json)\]|file:\/\/|\{"/i, `no fragment of a path, a link or data: ${line}`);
      assert.match(line, /turn \d+: \S.*[.?]$/, `a sentence, whole: ${line}`);
    }
    assert.ok(!words.some((l) => l.includes(`[s:${schemas}:`) || l.includes(`[s:${card}:`)), `the links and the card are not quoted: ${words.join("\n")}`);
    assert.ok(words.some((l) => l.endsWith("turn 1: Antigravity reads its quota bars from cloudcode-pa, which the ACP agent authenticates to.")), words.join("\n"));
  }));
