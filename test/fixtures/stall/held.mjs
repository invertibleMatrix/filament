// A test file that leaves a request open on its fake server (test/test-stall.test.js): its test passes, and its close
// of the server waits on that request, which never ends, so its process is held until something ends it.
import { after, test } from "node:test";
import { createServer, get } from "node:http";

// It answers nothing.
const server = createServer(() => {});

test("a request left open on a fake server", async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const came = new Promise((r) => server.once("request", () => r(undefined)));
  get(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}/`).on("error", () => {});
  await came;
});

after(() => void server.close());
