// @ts-check
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readLogin } from "../src/adapters/agents/acp/detect.js";
import { RpcProcess } from "../src/adapters/agents/agent-process.js";
import { NODE } from "./helpers/runtime.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

const wrapper = `
  const child = require("node:child_process").spawn(process.argv[2], ["-e", "setTimeout(()=>{},30000)"], { stdio:"ignore", windowsHide:true, detached:process.platform === "win32" });
  require("node:fs").writeFileSync(process.argv[1], String(child.pid));
  child.unref();
`;

// (fails before: yes — once the login wrapper exited, its child no longer belonged to a tree Filament could end)
test("a login wrapper that exits immediately takes its children with it, leaving an unrelated process alone", async () => {
  const file = join(scratchDir("login-child-"), "pid");
  const other = spawn(NODE, ["-e", "setTimeout(()=>{},30000)"], { windowsHide: true, stdio: "ignore" });
  let pid;
  try {
    const result = await readLogin({ status: { cmd: NODE, args: ["-e", wrapper + 'console.log("logged in")', file, NODE], parse: "codex" } });
    assert.equal(result.signedIn, true);
    pid = Number(readFileSync(file, "utf8"));
    assert.ok(pid > 0);
    await until(() => !alive(pid), "the login wrapper's child exited", { timeoutMs: 1800 });
    assert.ok(other.pid && alive(other.pid));
  } finally {
    other.kill();
    if (pid && alive(pid)) process.kill(pid, "SIGKILL");
  }
});

test("one reusable agent owns its children until the bridge ends it", async () => {
  const file = join(scratchDir("rpc-child-"), "pid");
  const serve = wrapper + `
    require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
      const q=JSON.parse(line);
      console.log(JSON.stringify({jsonrpc:"2.0",id:q.id,result:process.argv.slice(3)}));
    });
  `;
  const args = ["space here", 'a"b', "", "trailing slash \\", "π"];
  const rpc = new RpcProcess({ command: NODE, args: ["-e", serve, file, NODE, ...args] }).start();
  let pid;
  try {
    assert.deepEqual(await rpc.request("first", {}, 12000), args);
    pid = Number(readFileSync(file, "utf8"));
    assert.ok(alive(pid));
    assert.deepEqual(await rpc.request("again", {}, 12000), args);
    assert.ok(alive(pid));
    await rpc.kill();
    await until(() => !alive(pid), "the RPC child exited", { timeoutMs: 5000 });
  } finally {
    await rpc.kill();
    if (pid && alive(pid)) process.kill(pid, "SIGKILL");
  }
});

test("an agent whose host is killed loses its Windows job, including detached descendants", { skip: process.platform !== "win32" }, async () => {
  const file = join(scratchDir("agent-host-"), "pid");
  const agent = new URL("../src/adapters/agents/agent-process.js", import.meta.url);
  const code = `
    import { RpcProcess } from ${JSON.stringify(agent.href)};
    new RpcProcess({ command: process.argv[1], args: ["-e", process.argv[2], process.argv[3], process.argv[1]] }).start();
    setInterval(() => {}, 1000);
  `;
  const host = spawn(NODE, ["--input-type=module", "-e", code, NODE, wrapper + "setInterval(()=>{},1000)", file], { windowsHide: true, stdio: "ignore" });
  let pid;
  try {
    pid = await until(() => existsSync(file) && Number(readFileSync(file, "utf8")), "a detached grandchild to start");
    assert.ok(alive(pid));
    host.kill("SIGKILL");
    await until(() => !alive(pid), "the job to close with its host");
  } finally {
    if (!host.killed) host.kill();
    if (pid && alive(pid)) process.kill(pid, "SIGKILL");
  }
});
