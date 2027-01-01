import { keyboardOf, keyPress, textIn, typed } from "../../../src/panes/browser/keys";

const told = (was: string, is: string) => typed(was, is).map((one) => (one.kind === "text" ? `“${one.text}”` : `${one.type} ${one.key}`));

it("tells a letter as its key, and what comes as a whole as text", () => {
  expect(told("", "a")).toEqual(["keyDown a", "keyUp a"]);
  expect(typed("", "A")[0]).toMatchObject({ kind: "key", code: "KeyA", windowsVirtualKeyCode: 65, text: "A" });
  expect(told("hi", "hi ")).toEqual(["keyDown  ", "keyUp  "]);
  expect(told("", "+")).toEqual(["“+”"]);
  expect(told("", "é")).toEqual(["“é”"]);
  expect(told("", "hello there")).toEqual(["“hello there”"]);
});

it("takes back what the keyboard put right, and no more", () => {
  expect(told("ab", "a")).toEqual(["rawKeyDown Backspace", "keyUp Backspace"]);
  expect(told("teh", "the ")).toEqual(["rawKeyDown Backspace", "keyUp Backspace", "rawKeyDown Backspace", "keyUp Backspace", "“he ”"]);
  // A face is one letter to the page, as it is here.
  expect(told("a😀", "a")).toEqual(["rawKeyDown Backspace", "keyUp Backspace"]);
  for (const face of ["👍🏽", "👨‍👩‍👧", "❤️", "1️⃣", "🇵🇰", "🏴󠁧󠁢󠁥󠁮󠁧󠁿"]) expect(told(`a${face}`, "a")).toEqual(["rawKeyDown Backspace", "keyUp Backspace"]);
  expect(told("🇵🇰🇩🇪", "🇵🇰")).toEqual(["rawKeyDown Backspace", "keyUp Backspace"]);
  expect(told("same", "same")).toEqual([]);
});

it("knows the keys a phone has not, and puts in nothing for nothing", () => {
  expect(keyPress("Enter")[0]).toMatchObject({ type: "keyDown", key: "Enter", text: "\r" });
  expect(keyPress("Left").map(({ key }) => key)).toEqual(["ArrowLeft", "ArrowLeft"]);
  expect(textIn("")).toEqual([]);
});

it("brings up the keyboard its field wants", () => {
  expect(["email", "url", "search", "number", "tel", "lines", "password", ""].map(keyboardOf)).toEqual(["email-address", "url", "web-search", "numbers-and-punctuation", "numbers-and-punctuation", "default", "default", "default"]);
});
