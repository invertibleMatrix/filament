// @ts-check
// HarnessV3-SystemPrompt: the loop's prompt (PROMPT_VERSION 10; 11 since HarnessV3-Tools) — its sections, the sub-agent's variant, where the
// session's Environment sits — and the Environment held still through real loop turns: captured on the session's first
// turn, the same bytes on the next, and the same again after a restart (the chain keeps it). The capture itself is in
// environment.test.js.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply, TEST_ENVIRONMENT } from "./helpers/app.js";
import { systemPromptFor, PROMPT, PROMPT_VERSION } from "../src/app/agent/prompt.js";
import { loopSystem } from "../src/app/agent/system.js";
import { CONFIG_SCHEMA, FILAMENT_TRAILER } from "../src/core/schema.js";
import { SUBAGENT_OFF } from "../src/app/agent/tools.js";
import { SHELL } from "../src/adapters/tools/shell.js";
import { CODER_TRAILER_TEXT, TRAILER_BLOCK, agentContext } from "../src/app/agent-context.js";
import { GUIDE_WEIGH, guideBlock } from "../src/core/watchers.js";
import { guideWords } from "../src/core/routines.js";
import { contextState, contextUpdate, openedWith } from "../src/adapters/agents/context.js";
import { removeDirs } from "./helpers/wait.js";

describe("the prompt's sections", () => {
  const ENV = "# Environment\nCaptured when this session started: …";
  test("the version: 10 gave the prompt its sections and the Environment, 11 the tools at Claude Code's level, 12 a team's lead and its workers, 13 the lead's watch, messages and corrections and the developer's answer to a worker, 14 how a lead's orders reach the work, 15 the task graph's section, 16 its sub-agents' tasks and their report, 17 a lead's graph, its workers' and its reviewers' report lines, 18 a failed graph task sent back to its last worker, 19 a saved agent's card, 23 a sub-agent the developer launched waits for their answer, 24 a lead that reads along with its workers, 25 its answer to a worker that waits for the developer's, 26 a team that briefs, checks and answers as a real team does, 27 a lead that looks when something is new, workers that ask it and plans it reviews, 28 a coding agent's third read of a worker it leads, its brief and reports whole, 29 a team that works as engineers with a senior lead: a lead that plans the whole work first, and every worker that may ask it, 30 a lead that reads what its workers say and do, never what they think, 31 a lead that may launch a brief as two or three attempts at once, 32 a model that takes no tools told why it has none (HarnessV4_Tasks E4), 33 a task's check Filament runs itself (HarnessV3-TaskGraph-v2 V2-1), 39 a saved agent that starts apart and the context window, 40 a crew's models as an order (U13-D12)", () => {
    assert.equal(PROMPT_VERSION, 145);
  });

  // (fails before: yes — no word on when a thread and when a sub-agent; the owner's design of 11-30, card 8)
  test("the main agent with the thread tool reads when a thread and when a sub-agent; a sub-agent and a chat without the tool do not", () => {
    const p = systemPromptFor({ root: "R", delegateRead: false });
    assert.ok(p.includes(PROMPT.threadOrAgent));
    assert.equal(PROMPT.threadOrAgent, "Thread or sub-agent. Use a sub-agent (agent) for a bounded job that ends in one answer: a review, a search, one build step. Use a thread (thread) for a workstream: work that needs its own sub-agents, this chat's full permissions, its own model, many steps, or the person's attention along the way. Give each thread its own files, its own branch, and a brief that says what to send back. Start only as many as you can keep track of.");
    assert.ok(!PROMPT.threadOrAgent.includes("—"), "a coding agent reads the same words: no em dash (the owner's tool plan of 11-08)");
    assert.ok(p.indexOf(PROMPT.threadOrAgent) > p.indexOf(PROMPT.agentRecipes), "after the agent tool's lines");
    assert.ok(!systemPromptFor({ root: "R", delegateRead: false, toolsOff: ["thread"] }).includes(PROMPT.threadOrAgent), "the tool switched off or not offered");
    assert.ok(!systemPromptFor({ root: "R", delegateRead: false, toolsOff: ["agent"] }).includes(PROMPT.threadOrAgent), "nor where the agent tool it names is off");
    assert.ok(!systemPromptFor({ root: "R", delegateRead: false, toolsOff: SUBAGENT_OFF, subagent: true }).includes(PROMPT.threadOrAgent));
  });

  // (fails before: the prompt was one run of sentences — nothing on how to work, git safety, secrets, injected text)
  test("the main agent's: role and folder, how to work, the tools, care, talking, the window, the report — the Environment last", () => {
    const p = systemPromptFor({ root: "R", delegateRead: false, environment: ENV });
    const order = [PROMPT.role, "Working folder: R", PROMPT.headWork, PROMPT.ambiguity, PROMPT.headTools, PROMPT.hands, PROMPT.permission, PROMPT.craft, PROMPT.headCare, PROMPT.careLook, PROMPT.careAsk, PROMPT.care, PROMPT.headTalk, PROMPT.talk, PROMPT.steering, PROMPT.headContext, PROMPT.context, PROMPT.report, ENV];
    let at = -1;
    for (const part of order) {
      const i = p.indexOf(part);
      assert.ok(i > at, `"${part.slice(0, 40)}" comes after what precedes it (at ${i}, previous ${at})`);
      at = i;
    }
    assert.ok(p.endsWith(ENV), "the Environment closes the prompt, so every static section leads the cached prefix");
    assert.ok(!p.includes(PROMPT.subagentAmbiguity) && !p.includes(PROMPT.subagentCareAsk));
    assert.ok(p.includes("\n\n# How you work\n"), "sections are set apart by a blank line");
    assert.equal(systemPromptFor({ root: "R", delegateRead: false }).includes("# Environment"), false, "no capture, no section");
  });

  test("a sub-agent's: nobody to ask or talk to — its own ambiguity and care lines, its report, the same Environment", () => {
    const s = systemPromptFor({ root: "R", delegateRead: false, toolsOff: SUBAGENT_OFF, subagent: true, environment: ENV });
    assert.ok(s.startsWith(PROMPT.subagentRole));
    for (const part of [PROMPT.work, PROMPT.subagentAmbiguity, PROMPT.craft, PROMPT.subagentCareAsk, PROMPT.care, PROMPT.context, PROMPT.subagentReport]) assert.ok(s.includes(part), part.slice(0, 50));
    for (const part of [PROMPT.ambiguity, PROMPT.careAsk, PROMPT.headTalk, PROMPT.steering, PROMPT.report, PROMPT.plan, PROMPT.ask]) assert.ok(!s.includes(part), `not for a sub-agent: ${part.slice(0, 50)}`);
    assert.ok(s.endsWith(ENV));
    assert.ok(!s.includes(PROMPT.subagentReadOnly), "Builder may change files");
    assert.ok(systemPromptFor({ root: "R", delegateRead: false, toolsOff: SUBAGENT_OFF, subagent: true, readOnly: true }).includes(PROMPT.subagentReadOnly));
  });

  // (fails before: yes — version 121, after the watchers of 11-11: a watcher the person let guide writes to the chat it
  // watches, between its agent's ticks or as a turn, and the line named the developer's message alone)
  test("the steering line names a watcher's guidance beside the developer's message: none of theirs, weighed as Filament's words with it say — for the chat's own agent, whom a watcher guides", () => {
    assert.equal(PROMPT.steering, "A message from the developer may arrive between ticks, relayed by Filament; acknowledge it in your next reply before acting on it. Guidance from a watcher the developer switched on to review this chat may arrive the same way, or as a message of Filament's that starts a turn: it is no message of the developer's, and Filament's words with it say how to weigh it.");
    // The words it points to, which say whose it is and how to weigh it: the line adds no rule to them.
    const note = guideBlock("Supervisor", ["Run the skipped test."]);
    assert.ok(note.startsWith("Guidance from “Supervisor”, a watcher the person switched on to review this chat, relayed by Filament (1 message). ") && note.endsWith(`\n${GUIDE_WEIGH}`), note);
    const turn = guideWords(/** @type {any} */ ({ id: "r1", title: "Supervisor" }), { project: "Shop", byName: "Review", text: "Run the skipped test." });
    assert.match(turn, /^\[Filament: guidance from the watcher “Supervisor” \(r1\) of Shop's Space, which the person switched on to review this chat\. It was written by Review's agent, never by the person\. Weigh it as a reviewer's advice: /);
    // Guidance goes into the chat's own turn (the server's `chatSteer`), never into a sub-agent's run.
    assert.ok(systemPromptFor({ root: "R", delegateRead: false }).includes(`\n${PROMPT.steering}\n`));
    const sub = systemPromptFor({ root: "R", delegateRead: false, toolsOff: SUBAGENT_OFF, subagent: true });
    assert.ok(!sub.includes(PROMPT.steering) && !/[Gg]uidance/.test(sub), "a sub-agent's prompt says nothing of a watcher");
  });

  // (fails before: yes — every sub-agent read that nobody can approve a call for it)
  test("a sub-agent the developer launched, where their page can answer: its permission line says a call waits for them; nothing else differs", () => {
    const plain = systemPromptFor({ root: "R", delegateRead: false, toolsOff: SUBAGENT_OFF, subagent: true, environment: ENV });
    const attended = systemPromptFor({ root: "R", delegateRead: false, toolsOff: SUBAGENT_OFF, subagent: true, attended: true, environment: ENV });
    assert.ok(plain.includes(PROMPT.subagentPermission) && !plain.includes(PROMPT.attendedPermission));
    assert.ok(attended.includes(PROMPT.attendedPermission) && !attended.includes(PROMPT.subagentPermission));
    assert.equal(attended.replace(PROMPT.attendedPermission, PROMPT.subagentPermission), plain);
    assert.match(PROMPT.attendedPermission, /waits for their answer/);
    // The main agent's own prompt never reads it.
    assert.ok(!systemPromptFor({ root: "R", delegateRead: false, attended: true }).includes(PROMPT.attendedPermission));
  });

  test("the overlay replaces the role and the report only", () => {
    const o = systemPromptFor({ root: "R", delegateRead: false, overlay: "You are Ada.", environment: ENV });
    assert.ok(o.startsWith("You are Ada.\nWorking folder: R"));
    assert.ok(!o.includes(PROMPT.role) && !o.includes(PROMPT.report));
    for (const part of [PROMPT.work, PROMPT.craft, PROMPT.care, PROMPT.talk, ENV]) assert.ok(o.includes(part), "the sections stay under an overlay");
  });
});

describe("Filament's co-author line on a commit (version 108, sessions.commitTrailer)", () => {
  const TRAILER = "end it with the trailer Co-authored-by: Filament <noreply@filamentdev.com>.";
  const V107 = "Asked to commit, stage only this task's files and write the message in the repository's own style.";
  /** The care section's git line of a prompt. @param {string} p */
  const gitLine = (p) => p.split("\n").find((l) => l.startsWith("- Git: ")) || "";
  const SEATS = /** @type {Record<string, any>} */ ({
    agent: { root: "R", delegateRead: false },
    subagent: { root: "R", delegateRead: false, toolsOff: SUBAGENT_OFF, subagent: true },
  });

  // (fails before: yes — the git line had one sentence on a commit, and nothing said Filament's line)
  test("two fixed sentences: on, every seat's git line ends with the trailer; off, version 107's; nothing else moves", () => {
    assert.ok(PROMPT.care.includes(V107), "off: the sentence as version 107 had it");
    for (const [seat, args] of Object.entries(SEATS)) {
      const on = systemPromptFor({ ...args, trailer: true });
      const off = systemPromptFor({ ...args, trailer: false });
      assert.ok(gitLine(on).endsWith(`Asked to commit, stage only this task's files, write the message in the repository's own style and ${TRAILER}`), `${seat}: ${gitLine(on)}`);
      assert.ok(gitLine(off).endsWith(V107) && !off.includes("Co-authored-by"), seat);
      assert.equal(on.replace(PROMPT.careTrailer, PROMPT.care), off, `${seat}: the sentence alone differs`);
      assert.equal(systemPromptFor({ ...args, trailer: true }), on, `${seat}: the same bytes every time`);
    }
  });

  // (fails before: yes — the loop's prompt never read the setting)
  test("the loop reads the setting for every chat: on unless switched off, a sub-agent's too", () => {
    const sys = (/** @type {any} */ cfg, /** @type {any} */ host = null) => loopSystem({ cfg, doc: null, root: "R", host }).prompt;
    for (const cfg of [{ agentLoop: {} }, { agentLoop: {}, sessions: {} }, { agentLoop: {}, sessions: { commitTrailer: true } }]) assert.ok(gitLine(sys(cfg)).endsWith(TRAILER), JSON.stringify(cfg));
    const off = { agentLoop: {}, sessions: { commitTrailer: false } };
    assert.ok(gitLine(sys(off)).endsWith(V107));
    assert.ok(gitLine(sys({ agentLoop: {} }, { readOnly: false })).endsWith(TRAILER), "a sub-agent's prompt says it too");
    assert.ok(gitLine(sys(off, { readOnly: false })).endsWith(V107));
    assert.equal(/** @type {any} */ (CONFIG_SCHEMA.sessions).commitTrailer.default, true, "on as it ships");
  });

  // (fails before: yes — the owner's of 11-10: a coding agent's context said nothing of Filament's line, and Codex,
  // Cursor, Gemini and Qoder wrote their own or none)
  test("a coding agent: a standing block asks Filament's line in place of its own while on, the same line the loop asks; gone words when it goes off", () => {
    const body = () => ({ messages: [{ role: "user", content: "hi" }] });
    const on = agentContext({ format: "anthropic", body: body(), graph: false, trailer: true });
    const block = on.standing.find((b) => b.id === TRAILER_BLOCK);
    assert.ok(block, JSON.stringify(on.standing.map((b) => b.id)));
    assert.equal(block.text, `<filament-context kind="commits">\nWhen you commit, end the message with the trailer ${FILAMENT_TRAILER}, and add no co-author line of your own.\n</filament-context>`);
    assert.equal(block.text, CODER_TRAILER_TEXT);
    assert.equal(block.tool, undefined, "it stands whatever tools the session has");
    assert.ok(PROMPT.careTrailer.includes(FILAMENT_TRAILER), "the loop's sentence and the agent's block ask the same line");
    assert.equal(FILAMENT_TRAILER, "Co-authored-by: Filament <noreply@filamentdev.com>");
    assert.equal(agentContext({ format: "anthropic", body: body(), graph: false }).standing.some((b) => b.id === TRAILER_BLOCK), false, "off, or not asked: none");
    const state = contextState();
    openedWith(state, on.standing);
    const update = contextUpdate(state, agentContext({ format: "anthropic", body: body(), graph: false, trailer: false }).standing);
    assert.deepEqual(update?.removed, [TRAILER_BLOCK]);
    assert.ok(update?.text.includes("Filament's co-author line is no longer asked: write commit messages in the repository's own style."), update?.text);
  });
});

describe("the Environment through real loop turns", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {string} */
  let root;
  /** @type {string[]} */
  const dirs = [];
  before(async () => {
    // The folder as the filesystem knows it, as a turn names it (turn.js `realFolder`): macOS's temporary folder lies
    // under /var, a link to /private/var.
    root = realpathSync(mkdtempSync(join(tmpdir(), "filament-sysprompt-")));
    dirs.push(root);
    up = await fakeUpstream(() => anthropicReply("", { model: "brain-model", blocks: [{ type: "text", text: "Done." }], usage: { input_tokens: 30, output_tokens: 7 } }));
  });
  after(async () => {
    await up.close();
    for (const d of dirs) {
      try {
        await removeDirs(d);
      } catch {}
    }
  });
  /** @param {any} cfg */
  const configure = (cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "brain-model": { input: 3, output: 15, contextTokens: 200000 } } }];
    cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
  };
  /** The system text of the newest model call. */
  const sentSystem = () => {
    const call = up.received.filter((c) => c.kind === "anthropic").at(-1);
    const sys = call?.body?.system;
    return Array.isArray(sys) ? sys.map((/** @type {any} */ b) => b.text).join("\n") : String(sys || "");
  };
  const envOf = (/** @type {string} */ sys) => sys.slice(sys.indexOf("# Environment"));
  /** @param {any} shim @param {string} id @param {string} content */
  const turn = async (shim, id, content) => {
    up.reset();
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    return sentSystem();
  };

  // (fails before: no Environment, and nothing that could hold one still from turn to turn)
  test("captured on the first turn, the same bytes on the next, and after a restart from the chain — never captured again", async () => {
    let captures = 0;
    /** A capture whose clock moves on every call: any second capture would show in the bytes. @param {string} r */
    const moving = async (r) => {
      captures++;
      const f = await TEST_ENVIRONMENT(r);
      return { ...f, clock: { ...f.clock, time: `09:${String(captures).padStart(2, "0")}` } };
    };
    const shim = await startApp({ memory: true, keep: true, configure, environment: moving });
    dirs.push(shim.dataDir);
    let id = "";
    let first = "";
    try {
      const created = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model", autoTitle: true } });
      assert.equal(created.status, 200, await created.clone().text());
      id = (await created.json()).id;
      const sys1 = await turn(shim, id, "first task");
      assert.ok(sys1.includes("# Environment"), "the first turn carries the section");
      first = envOf(sys1);
      assert.match(first, /Captured when this session started: Monday 2026-01-05, 09:\d\d/);
      assert.match(first, /- Model: brain-model, through Filament; context window 200,000 tokens/, "the turn's model and window are named");
      assert.match(first, new RegExp(`- Working folder: ${root.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")} — not a git repository`));
      const used = captures;
      const sys2 = await turn(shim, id, "second task");
      assert.equal(envOf(sys2), first, "the second turn sends the same bytes");
      assert.equal(captures, used, "and captured nothing new");
    } finally {
      await shim.stop();
    }
    const failing = async () => {
      captures++;
      throw new Error("a restarted process must not need to capture");
    };
    const again = await startApp({ memory: true, dataDir: shim.dataDir, configure, environment: failing });
    try {
      const before = captures;
      const sys3 = await turn(again, id, "third task, after a restart");
      assert.equal(envOf(sys3), first, "the chain's stored capture: the same bytes after a restart");
      assert.equal(captures, before, "the stored capture was used, not a new one");
    } finally {
      await again.stop();
    }
  });

  // (fails before: yes — the line named the model as the turn sent it, `brain-model-max`: every change of effort or fast
  // mode, between turns too, rewrote the system prompt and with it every cached byte after it; the owner's of 12-05)
  test("a change of effort or fast mode between turns moves no byte of the system prompt; another model does", async () => {
    const shim = await startApp({ memory: true, keep: true, configure, environment: TEST_ENVIRONMENT });
    dirs.push(shim.dataDir);
    try {
      const created = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model", autoTitle: true } });
      assert.equal(created.status, 200, await created.clone().text());
      const id = (await created.json()).id;
      /** @param {any} patch */
      const set = async (patch) => {
        const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch } });
        assert.equal(r.status, 200, await r.clone().text());
      };
      const sentModel = () => up.received.filter((c) => c.kind === "anthropic").at(-1)?.body;
      await set({ model: { effort: "low" } });
      const low = await turn(shim, id, "first task");
      const lowBody = sentModel();
      await set({ model: { effort: "max" } });
      const max = await turn(shim, id, "second task");
      const maxBody = sentModel();
      await set({ model: { fast: true } });
      const fast = await turn(shim, id, "third task");
      assert.notDeepEqual(maxBody.output_config, lowBody.output_config, "the turns did ask for another level");
      assert.match(envOf(low), /- Model: brain-model, through Filament; context window 200,000 tokens/, "the model itself, no level");
      assert.equal(max, low, "another level: the same bytes");
      assert.equal(fast, low, "fast mode: the same bytes");
      await set({ model: { name: "brain-other", fast: false } });
      assert.match(envOf(await turn(shim, id, "fourth task")), /- Model: brain-other, through Filament/, "another model is named");
    } finally {
      await shim.stop();
    }
  });

  test("the server's own capture, as a real turn sends it: the shell the hands run, Filament's listener, the folder", async () => {
    const shim = await startApp({ memory: true, configure, environment: null });
    dirs.push(shim.dataDir);
    try {
      const created = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model", autoTitle: true } });
      assert.equal(created.status, 200, await created.clone().text());
      const section = envOf(await turn(shim, (await created.json()).id, "where am I?"));
      assert.ok(section.includes(`- Shell: the bash tool runs ${{ "git-bash": "Git Bash", cmd: "cmd.exe", bash: "/bin/bash", sh: "/bin/sh" }[SHELL.kind]}`), section);
      assert.ok(section.includes(` on 127.0.0.1:${shim.port}. Never stop or restart it`), "the listener the server really bound");
      assert.ok(section.includes(`- Working folder: ${root}`));
    } finally {
      await shim.stop();
    }
  });

  // (fails before: yes — a real turn's git line said nothing of Filament's line, and no field of the page could turn it)
  test("turning off the trailer in global settings corrects the next message and changes the system prompt of fresh chats", async () => {
    const shim = await startApp({ memory: true, configure });
    dirs.push(shim.dataDir);
    try {
      const created = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model", autoTitle: true } });
      assert.equal(created.status, 200, await created.clone().text());
      const id = (await created.json()).id;
      const on = await turn(shim, id, "commit this");
      assert.ok(on.includes(PROMPT.careTrailer) && on.includes("write the message in the repository's own style and end it with the trailer Co-authored-by: Filament <noreply@filamentdev.com>."));
      const flip = await shim.api("/api/config/fields", { method: "PATCH", body: { set: { "sessions.commitTrailer": false } } });
      assert.equal(flip.status, 200, await flip.clone().text());
      const off = await turn(shim, id, "and this one");
      assert.equal(off, on);
      const body = up.received.filter(c => c.kind === "anthropic").at(-1)?.body;
      assert.match(JSON.stringify(body.messages.at(-1)), /switched off the Filament co-author trailer\. Omit it on commits\./);
      const fresh = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model", autoTitle: true } });
      assert.equal(fresh.status, 200, await fresh.clone().text());
      const next = await turn(shim, (await fresh.json()).id, "commit this too");
      assert.ok(next.includes(PROMPT.care) && !next.includes("Co-authored-by"), "off: version 107's sentence");
    } finally {
      await shim.stop();
    }
  });

  test("the New Task board weighs the section the first turn sends, and names it in a few words", async () => {
    const shim = await startApp({ memory: true, configure });
    dirs.push(shim.dataDir);
    try {
      const r = await shim.api("/api/sessions/draft-start", { method: "POST", body: { cwd: root, model: "brain-model", text: "hello" } });
      const d = await r.json();
      assert.equal(r.status, 200, JSON.stringify(d));
      assert.deepEqual(d.environment, { system: "Test OS 1", shell: SHELL.name, zone: "Europe/London", git: null });
      const bare = await startApp({ memory: true, configure, environment: async () => { throw new Error("no capture"); } });
      dirs.push(bare.dataDir);
      try {
        const r2 = await bare.api("/api/sessions/draft-start", { method: "POST", body: { cwd: root, model: "brain-model", text: "hello" } });
        const d2 = await r2.json();
        assert.equal(d2.environment, null, "a capture that fails leaves the section out, as the loop does");
        const prompt = (/** @type {any} */ x) => x.parts.find((/** @type {any} */ p) => p.id === "prompt").tokens;
        assert.ok(prompt(d) > prompt(d2), `the section is weighed in the prompt part (${prompt(d2)} → ${prompt(d)})`);
      } finally {
        await bare.stop();
      }
    } finally {
      await shim.stop();
    }
  });

});
