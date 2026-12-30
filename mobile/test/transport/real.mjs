// A Filament of its own, on scratch data, for the phone's connection to pair with: what host.mjs plays, this is.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import http from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as after } from "node:timers/promises";

// By its real name: a Mac's own temporary folder is a link, and the machine says where a thing truly is.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "filament-phone-")));
for (const name of ["FILAMENT_TEST_TMP", "TEMP", "TMP", "TMPDIR"]) process.env[name] = scratch;
// A project that comes to a machine goes under its home.
for (const name of ["HOME", "USERPROFILE"]) process.env[name] = scratch;
const { anthropicReply, fakeUpstream, startApp } = await import("../../../test/helpers/app.js");
const { connectTo } = await import("../../../src/services/machines/remotes.js");
// What it says of itself as it starts is no line of ours.
const say = console.log;
console.log = console.info = console.warn = () => {};

// Its model says one thing, once told to where the message asks it to wait. Told to RUN, it asks to run a command whose
// result makes it wait; told to PICK, it asks a question; told to WRITE, it says so, writes a file and reads it again; told
// to do so SLOWLY, its words come one by one; and one message has it fail for as long as it is broken.
let answer = null;
let broken = false;
const uses = (name, input, { id = "c1", says = "" } = {}) => anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [...(says ? [{ type: "text", text: says }] : []), { type: "tool_use", id, name, input }] });
async function* spoken(blocks, stop) {
  const event = (type, more = {}) => Buffer.from(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`);
  yield event("message_start", { message: { id: "msg", type: "message", role: "assistant", model: "m-1", content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  for (const [index, { type, words, input, ...block }] of blocks.entries()) {
    yield event("content_block_start", { index, content_block: { type, ...block, ...(input ? { input: {} } : { [type]: "" }) } });
    if (input) yield event("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } });
    else for (const word of words.split(/(?<= )/)) {
      yield event("content_block_delta", { index, delta: { type: `${type}_delta`, [type]: word } });
      await after(15);
    }
    yield event("content_block_stop", { index });
  }
  yield event("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } });
  yield event("message_stop");
}
const LONG = Array.from({ length: 120 }, (_, i) => `word${i}`).join(" ");
const SLOWLY = [
  [{ type: "thinking", words: "Where is it kept? I look before I write." }, { type: "text", words: "I write it down first." }, { type: "tool_use", id: "w9", name: "write", input: { path: "slowly.txt", content: "One\nTwo\n" } }],
  [{ type: "text", words: "Now I read it again." }, { type: "tool_use", id: "r9", name: "read", input: { path: "slowly.txt" } }],
  [{ type: "text", words: `It is done: ${LONG}` }],
];
const NOTES = Array.from({ length: 500 }, (_, i) => `Line ${i + 1} of the notes`).join("\n");
const model = await fakeUpstream(async (call) => {
  if (call.kind !== "anthropic") return undefined;
  const said = JSON.stringify(call.body?.messages?.at(-1) ?? "");
  const all = JSON.stringify(call.body?.messages ?? "");
  if (all.includes("SLOWLY") && call.body.stream) {
    const at = all.split('"type":"tool_result"').length - 1;
    return { body: ReadableStream.from(spoken(SLOWLY[at], at < 2 ? "tool_use" : "end_turn")) };
  }
  if (said.includes("BREAK") && broken) return { status: 400, json: { type: "error", error: { type: "invalid_request_error", message: "The model is broken" } } };
  if (!said.includes("tool_result")) {
    if (said.includes("RUN")) return uses("bash", { command: `node -e "console.log('wait')"` });
    if (said.includes("WRITE")) return uses("write", { path: "notes.txt", content: NOTES }, { id: "w1", says: "I write it first." });
    if (said.includes("PICK")) return uses("ask", { question: "Which colour?", options: [{ label: "Red (Recommended)", description: "Warm" }, { label: "Blue" }] });
  }
  if (said.includes('"w1"')) return uses("read", { path: "notes.txt" }, { id: "r1", says: "Then I read it." });
  if (said.includes("wait")) await new Promise((done) => (answer = done));
  return anthropicReply(said.includes("tool_result") ? `It said: ${/Blue|Red|wait|denied|Line \d+/i.exec(said)?.[0]}` : "Here it is.", { model: "m-1" });
});
const app = await startApp({
  memory: true,
  overrides: { lanHost: "127.0.0.1" },
  configure: (config, { dataDir }) => {
    writeFileSync(join(dataDir, "machine.json"), JSON.stringify({ version: 1, id: randomUUID(), name: process.argv[2] ?? "PC" }));
    config.server.lan = { enabled: true, port: 0 };
    config.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: model.url, apiKey: "s", enabled: true }];
    config.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
    config.agentLoop = { ...config.agentLoop, enabled: true, permissions: "edit", roots: [scratch], readerModel: "" };
  },
});
const { listening, fingerprint } = app.started.lan;
const ask = async (method, path, body) => (await fetch(app.url + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const TELL = {
  "/code": async () => (await ask("POST", "/api/remote/pair", { scope: "full" })).code,
  "/code-view": async () => (await ask("POST", "/api/remote/pair", { scope: "view" })).code,
  "/links": async () => (await ask("POST", "/api/remote/pair", { scope: "full" })).links,
  "/chat": async () => (await ask("POST", "/api/sessions", { cwd: scratch, model: "m-1" })).id,
  // A chat of Filament's own agent, given that to do.
  "/agent": async (words) => {
    const { id } = await ask("POST", "/api/sessions", { cwd: scratch, model: "agent/m-1", preset: "plain" });
    void ask("POST", "/api/sessions/" + id + "/turns", { content: words, stream: false }).catch(() => {});
    return id;
  },
  // One that wrote a file and read it, in a folder of its own.
  "/worked": async () => {
    const { id } = await ask("POST", "/api/sessions", { cwd: mkdtempSync(join(scratch, "work-")), model: "agent/m-1", preset: "plain" });
    await TELL["/say"](id + " WRITE");
    return id;
  },
  // Says that in a chat, and waits for its answer.
  "/say": async (words) => {
    const [, id, content] = /^(\S+) (.*)$/.exec(words);
    await ask("POST", "/api/sessions/" + id + "/turns", { content, stream: false });
  },
  // One whose agent does the same, and is heard as it writes.
  "/slowly": async () => {
    const { id } = await ask("POST", "/api/sessions", { cwd: mkdtempSync(join(scratch, "work-")), model: "agent/m-1", preset: "plain" });
    const says = await fetch(`${app.url}/api/sessions/${id}/turns`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "SLOWLY", stream: true }) });
    void says.text().catch(() => {});
    return id;
  },
  // Another effort for the turns to come.
  "/effort": (id) => ask("PATCH", "/api/sessions/" + id + "/settings", { model: { effort: "high" } }),
  // One it was sent with a picture, which fails while the model is broken.
  "/pictured": async () => {
    const { id } = await ask("POST", "/api/sessions", { cwd: scratch, model: "agent/m-1", preset: "plain" });
    const content = [{ type: "image", source: { type: "base64", media_type: "image/png", data: PIXEL } }, { type: "text", text: "BREAK" }];
    void ask("POST", "/api/sessions/" + id + "/turns", { content, stream: false }).catch(() => {});
    return id;
  },
  // How many pictures the newest message of a chat holds.
  "/pictures": async (id) => (await ask("GET", "/api/sessions/" + id + "/transcript?work=0&limit=1")).turns.at(-1).user.content.filter((block) => block.type === "image").length,
  "/broken": (on) => void (broken = on === "yes"),
  "/turns": async (id) => (await ask("GET", "/api/sessions/" + id + "/transcript?work=0")).turns.length,
  // The transcript of a loop's round, which is no chat of the person's.
  "/round": async () => {
    const id = await TELL["/chat"]();
    app.app.memory.archive.setChainKind(id, "tick");
    return id;
  },
  // A folder of its own, in the one the chats work in.
  "/folder": async () => {
    const folder = mkdtempSync(join(scratch, "work-"));
    mkdirSync(join(folder, "within"));
    return folder;
  },
  // A chat in a repository, in which someone else left a file uncommitted.
  "/repository": async () => {
    const folder = mkdtempSync(join(scratch, "repository-"));
    const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: folder, stdio: "ignore" });
    git("init", "-b", "main");
    writeFileSync(join(folder, ".gitignore"), "kept/\n");
    writeFileSync(join(folder, "level.txt"), "one\n");
    git("add", ".");
    git("commit", "-m", "First");
    writeFileSync(join(folder, "level.txt"), "two\n");
    return { folder, id: (await ask("POST", "/api/sessions", { cwd: folder, model: "m-1" })).id };
  },
  // Pairs this machine with the one of that link.
  "/keep": async (link) => void (await connectTo(app.dataDir, link, { name: "PC" })),
  // A turn of that chat, begun on the computer itself: over once it has its answer.
  "/turn": (id) => ask("POST", "/api/sessions/" + id + "/turns", { content: "wait", stream: false }),
  "/waits": async () => !!answer,
  "/answer": async () => {
    const go = answer;
    answer = null;
    go();
  },
  "/devices": async () => (await ask("GET", "/api/remote/devices")).devices.filter((d) => d.revokedAt == null).map((d) => d.name),
  "/revoke": async () => {
    for (const { id } of (await ask("GET", "/api/remote/devices")).devices) await ask("DELETE", "/api/remote/devices/" + id);
  },
};
const told = http.createServer(async (req, res) => {
  const [what, with_ = ""] = req.url.split("?");
  res.end(JSON.stringify((await TELL[what](decodeURIComponent(with_))) ?? null));
});
told.listen(0, "127.0.0.1");
await once(told, "listening");
say(JSON.stringify({ origin: `https://127.0.0.1:${listening.port}`, print: fingerprint, told: `http://127.0.0.1:${told.address().port}` }));
process.stdin
  .on("close", async () => {
    await app.stop();
    await model.close();
    // Not in one go: Windows lets go of a watched folder only once this process has had a turn to.
    await rm(scratch, { recursive: true, force: true, maxRetries: 20 });
    setTimeout(process.exit, 100, 0);
  })
  .resume();
