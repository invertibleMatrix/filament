import { MAX_BYTES, PICTURE_MAX_BYTES } from "../../../src/ui/harness/lib/attached.js";
import { contentOf, overMuch, picturesOf, saysOf, take, type Found } from "../../src/composer/attach";
import { pieces } from "./pieces";

const MB = 1024 * 1024;
const given = (name: string, type: string, size = 1000): Found => ({ uri: name, name, type, size });

it("keeps a picture a model reads as it is, and draws one of a camera's anew, upright", async () => {
  const phone = pieces({ "a.png": 1000, "b.HEIC": 2 * MB, "c.jpg": 3 * MB });
  const { all, why } = await take([given("a.png", "image/png"), given("b.HEIC", "image/heic", 2 * MB), given("c.jpg", "image/jpeg", 3 * MB)], [], phone.here);
  expect(all.map((piece) => saysOf(piece).facts)).toEqual(["PNG · 1000 bytes", "JPG · 2 MB", "JPG · 3 MB"]);
  expect([why, phone.drawn]).toEqual([[], ["b.HEIC image/jpeg", "c.jpg image/jpeg"]]);
  expect(all).toMatchObject([{ kind: "image", type: "image/png", size: 1000, file: "1.png" }, { type: "image/jpeg", file: "2.jpg" }, { type: "image/jpeg", file: "3.jpg" }]);
});

it("makes a picture smaller until a model takes it, and says from what", async () => {
  const phone = pieces({ "big.png": 9 * MB });
  const { all } = await take([given("big.png", "image/png", 9 * MB)], [], phone.here);
  expect(all[0]!.size).toBeLessThanOrEqual(PICTURE_MAX_BYTES);
  expect(all[0]!.smaller).toEqual({ from: 9 * MB, type: "image/png" });
  expect(saysOf(all[0]!).facts).toMatch(/^PNG · .* · made smaller$/);
});

it("takes ten, each of 20 MB at most and no more than a request holds, and says which it left", async () => {
  const many = Array.from({ length: 12 }, (_, i) => given(`${i}.png`, "image/png"));
  const phone = pieces({ ...Object.fromEntries(many.map(({ uri }) => [uri, 1000])), "zip": "PK\0\0", "a.pdf": 15 * MB, "b.pdf": 15 * MB });
  expect(await take(many, [], phone.here)).toMatchObject({ all: { length: 10 }, why: ["You can attach up to 10 attachments"] });
  const { all, why } = await take([given("film.mov", "video/quicktime", MAX_BYTES + 1), given("zip", "application/zip"), given("gone.txt", "text/plain"), given("a.pdf", "application/pdf", 15 * MB), given("b.pdf", "application/pdf", 15 * MB)], [], phone.here, 32 * MB);
  expect(all.map(({ name }) => name)).toEqual(["a.pdf"]);
  expect(why).toEqual(["film.mov is over 20 MB", "zip is no picture, no PDF and no text: an agent could not read it", "gone.txt could not be read", expect.stringMatching(/^b\.pdf would take this message to 40 MB, past the 32 MB/)]);
});

it("weighs a text by what goes of it, and what came together by other ways once more", async () => {
  const logs = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`${i}.log`, "y".repeat(300_000)]));
  const phone = pieces(logs);
  const { all, why } = await take(Object.keys(logs).map((name) => given(name, "text/plain", 19 * MB)), [], phone.here);
  expect([all.length, why, overMuch(all), saysOf(all[0]!).facts]).toEqual([5, [], "", "LOG · 19 MB"]);
  const pdf = { id: "p", kind: "pdf" as const, name: "a.pdf", type: "application/pdf", size: 19 * MB, file: "a" };
  expect(overMuch([pdf, pdf, pdf])).toMatch(/take some out and send again$/);
  expect(overMuch([...all, ...all, all[0]!])).toBe("You can attach up to 10 attachments");
});

it("hands a message over with each file's name in place of its bytes, and text as it is", async () => {
  const phone = pieces({ "a.png": 10, "notes.md": "x".repeat(200_010), "plain": "%PDF-1.7 …" });
  const { all } = await take([given("a.png", "image/png"), given("notes.md", "text/markdown"), given("plain", "")], [], phone.here);
  expect(all.map(({ kind }) => kind)).toEqual(["image", "text", "pdf"]);
  const { content, carries } = await contentOf("Look", all, phone.here);
  const [picture, text, pdf, words] = content;
  expect(words).toEqual({ type: "text", text: "Look" });
  expect(text.text).toContain(`File: notes.md\n\`\`\`\n${"x".repeat(200_000)}\n`);
  expect(carries).toEqual({ [picture.source.data]: "own:1.png", [pdf.source.data]: "own:3.pdf" });
  const { images, carries: theirs } = picturesOf([all[0]!], phone.here);
  expect(images).toEqual([{ name: "a.png", mediaType: "image/png", data: Object.keys(theirs)[0] }]);
  phone.here.only([]);
  await expect(contentOf("Look", all, phone.here)).rejects.toThrow("a.png is no longer on this phone: take it out, or add it again");
  expect(await contentOf("Only words", [], phone.here)).toEqual({ content: [{ type: "text", text: "Only words" }] });
});
