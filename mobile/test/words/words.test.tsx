import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { CHAT_LINK } from "../../../src/ui/harness/lib/labels.js";
import { dark, light } from "../../src/look/colors";
import { LONG_ANSWER } from "../../src/sample/answer";
import { Answer } from "../../src/words/Answer";
import { liveAnswer } from "../../src/words/live";
import { lookOf } from "../../src/words/look";
import { usePictures } from "../../src/words/pictures";
import { CHAT, hostOf, NOWHERE, placeOf } from "../../src/words/places";

const cutEvery = (n: number, words: string) => Array.from({ length: Math.ceil(words.length / n) }, (_, i) => words.slice(0, (i + 1) * n));

describe("an answer while it is written", () => {
  it("ends the same as the whole, wherever it was cut", () => {
    expect(LONG_ANSWER.length).toBeGreaterThan(15_000);
    for (const n of [50, 7, 1]) {
      const live = liveAnswer();
      for (const so of cutEvery(n, n === 1 ? LONG_ANSWER.slice(0, 3000) : LONG_ANSWER)) live.say(so);
      live.end();
      expect(live.stream.getText()).toBe(n === 1 ? LONG_ANSWER.slice(0, 3000) : LONG_ANSWER);
    }
  });

  it("takes other words in place of its own where they do not go on from them", () => {
    const live = liveAnswer("I will read the");
    live.say("I will read the file.");
    live.say("I read the file.");
    expect(live.stream.getText()).toBe("I read the file.");
    live.say("");
    expect(live.stream.getText()).toBe("");
  });

  it("is on the page as it comes, and stays when it ends", async () => {
    const live = liveAnswer();
    await render(<Answer live={live} onOpen={() => {}} testID="answer" />);
    const frames = async (n: number) => { for (let i = 0; i < n; i++) await act(() => new Promise((next) => setTimeout(next, 16))); };
    live.say("Half of");
    await frames(5);
    expect(screen.getByTestId("answer")).toHaveTextContent("Half of");
    live.say("Half of it, then all");
    live.end();
    await frames(5);
    expect(screen.getByTestId("answer")).toHaveTextContent("Half of it, then all");
  });
});

describe("a link in an answer", () => {
  it("leads to a chat or to the web, and nowhere else", () => {
    expect(placeOf("chat:belt-touch")).toEqual({ chat: "belt-touch" });
    expect(placeOf("https://web.dev/a?b#c")).toEqual({ web: "https://web.dev/a?b#c" });
    for (const other of ["javascript:alert(1)", "file:///etc/hosts", "intent://x#Intent;end", "/api/sessions", "chat:a/../b", "chat:", "HTTPS://web.dev", "tel:112"]) expect(placeOf(other)).toBeNull();
  });

  it("looks like a link only where it leads somewhere", () => {
    for (const url of ["chat:belt-touch", "https://web.dev", "javascript:x", "/api/x", "chat:a/b", "HTTPS://web.dev"]) expect([url, new RegExp(NOWHERE).test(url)]).toEqual([url, placeOf(url) === null]);
    expect(new RegExp(CHAT).test("chat:belt-touch")).toBe(true);
    // The longest pattern that fits is the one used: the one for nowhere must win over a chat's.
    expect(NOWHERE.length).toBeGreaterThan(CHAT.length);
  });

  it("takes the chats the desktop tags", () => {
    const [[, , id]] = [...LONG_ANSWER.matchAll(CHAT_LINK)];
    expect(placeOf(`chat:${id}`)).toEqual({ chat: "belt-touch" });
  });

  it("opens where it leads when it is pressed, and does nothing otherwise", async () => {
    const onOpen = jest.fn();
    await render(<Answer words="[here](https://web.dev) or [there](file:///etc)" onOpen={onOpen} />);
    await fireEvent.press(screen.getByText("there"));
    expect(onOpen).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("here"));
    expect(onOpen).toHaveBeenCalledWith({ web: "https://web.dev" });
  });
});

describe("a picture in an answer", () => {
  it("is asked of its host once it is wanted, in every place it stands, and not again held", async () => {
    const { result } = await renderHook(() => usePictures());
    const url = "https://me@pictures.example:8080/a.png?chat=secret";
    const asked = jest.fn();
    const twice = [0, 1].map(() => Promise.resolve(result.current.source({ url })).then(asked));
    void Promise.resolve(result.current.source({ url: "https://other.example/b.png" })).then(asked);
    await act(async () => {});
    expect(asked).not.toHaveBeenCalled();
    await render(result.current.renderers.image({ url, altText: "The stick" })!);
    screen.getByText("The stick");
    screen.getByText("From pictures.example:8080");
    await fireEvent.press(screen.getByText("Show image"));
    await Promise.all(twice);
    expect(asked.mock.calls).toEqual([[{ uri: url }], [{ uri: url }]]);
    expect(result.current.renderers.image({ url, altText: "" })).toBeUndefined();
    expect(result.current.source({ url })).toEqual({ uri: url });
  });

  it("names the host a request would reach", () => {
    expect(hostOf("https://web.dev@evil.example/x")).toBe("evil.example");
  });

  it("is its words alone where its address is not of the web", async () => {
    const { result } = await renderHook(() => usePictures());
    for (const url of ["/api/sessions/1/archive", "//evil.example/x", "file:///sdcard/a.png", "data:image/png;base64,AA"]) {
      expect(result.current.source({ url })).toEqual({ uri: "" });
      await act(() => result.current.show({ url }));
      expect(result.current.source({ url })).toEqual({ uri: "" });
      const { unmount } = await render(result.current.renderers.image({ url, altText: "A map" })!);
      screen.getByText("A map");
      expect(screen.queryByText("Show image")).toBeNull();
      await unmount();
    }
  });
});

it("has a look for each theme, made once", () => {
  expect(lookOf(dark)).toBe(lookOf(dark));
  expect(lookOf(light).paragraph?.color).toBe(light.l1);
});
