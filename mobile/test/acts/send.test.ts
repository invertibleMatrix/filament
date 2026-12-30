// What the person hears of an ask that its machine refused.
import { createSend, type Refused } from "../../src/acts/send";
import { createStore } from "../../src/store/store";

const answers = (status: number, body: string) => createSend({
  wire: { at: () => ({ id: "pc", call: async () => ({ status, body }) }) as never },
  machines: createStore({ all: [{ id: "pc", name: "PC" }] as never }),
});

it.each([
  [409, { error: "It waits no more" }, "It waits no more"],
  [400, { type: "error", error: { type: "invalid_request_error", message: "The key is no good" } }, "The key is no good"],
  [500, { error: { type: "api_error" } }, "PC answered 500"],
  [502, "<html>", "PC answered 502"],
])("says why, in the words of a %i", async (status, body, words) => {
  const why: Refused = await answers(status, typeof body === "string" ? body : JSON.stringify(body))("pc", "/sessions/c/turns").then(() => null, (why) => why);
  expect([why.message, why.status]).toEqual([words, status]);
});
