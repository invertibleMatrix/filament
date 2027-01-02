import { Platform } from "react-native";
import { renderHook } from "@testing-library/react-native";
import { useFollow } from "../../src/chat/follow";

const PAGE = 800;
let clock = 0;
beforeEach(() => { clock = 1_000_000; jest.spyOn(Date, "now").mockImplementation(() => clock); });
afterEach(() => jest.restoreAllMocks());

const chat = async ({ opens = true } = {}) => {
  const scrollToEnd = jest.fn();
  const list = { current: { getNativeScrollRef: () => ({ scrollToEnd }) } };
  const { result } = await renderHook(() => useFollow(list as never));
  const { away, heard, onContentInsetChange, hold, opened, take } = result.current;
  let high = 3000;
  let y = high - PAGE;
  const event = () => ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: high }, layoutMeasurement: { width: 400, height: PAGE } } }) as never;
  const to = (next: number) => { y = next; heard.onScroll(event()); };
  to(y);
  const open = () => { opened(); clock += 1000; };
  if (opens) open();
  return {
    to,
    open,
    /** What the finger does, from where the page stands. */
    pull: (...by: number[]) => { heard.onScrollBeginDrag(); for (const step of by) to(y + step); },
    release: () => heard.onScrollEndDrag(event()),
    fling: (...by: number[]) => { heard.onScrollEndDrag(event()); heard.onMomentumScrollBegin(); for (const step of by) to(y + step); heard.onMomentumScrollEnd(event()); },
    /** More is written; answers whether the page went to its end for it, and how. */
    grow: (by = 60) => {
      scrollToEnd.mockClear();
      high += by;
      heard.onContentSizeChange(400, high);
      return scrollToEnd.mock.calls.length ? (scrollToEnd.mock.calls[0][0].animated ? "slid" : "went") : "stayed";
    },
    room: (bottom: number) => {
      scrollToEnd.mockClear();
      onContentInsetChange({ top: 0, left: 0, right: 0, bottom });
      return scrollToEnd.mock.calls.length ? "went" : "stayed";
    },
    wait: (ms: number) => { clock += ms; },
    /** Nothing comes for a while; answers whether it went to its end then. For fake timers. */
    still: () => {
      scrollToEnd.mockClear();
      jest.advanceTimersByTime(600);
      return scrollToEnd.mock.calls.length ? "went" : "stayed";
    },
    hold,
    take,
    away: () => away.get().on,
  };
};

describe("a chat that is being written", () => {
  it("stays at its end, however late its own scrolls are heard", async () => {
    const page = await chat();
    expect(page.grow()).toBe("went");
    page.grow();
    page.grow();
    page.to(2320);
    expect(page.grow()).toBe("went");
  });

  it("opens at its end, whatever way the list takes there", async () => {
    const page = await chat({ opens: false });
    page.to(1400);
    page.to(700);
    expect(page.grow()).toBe("went");
    page.open();
    expect(page.grow()).toBe("went");
  });

  it("lets go of a finger before it stands", async () => {
    const page = await chat({ opens: false });
    page.pull(-300);
    page.release();
    expect(page.grow()).toBe("stayed");
    page.open();
    expect(page.grow()).toBe("stayed");
  });

  it("lets go as a finger pulls it up, however little", async () => {
    const page = await chat();
    page.pull(-6);
    expect(page.grow()).toBe("stayed");
    page.pull(-300);
    page.release();
    expect(page.grow()).toBe("stayed");
  });

  it("lets go of a scroll upward that no finger made", async () => {
    const page = await chat();
    page.to(900);
    expect(page.grow()).toBe("stayed");
  });

  it("stays at its end as the keyboard goes, whichever is heard first", async () => {
    const page = await chat();
    page.room(300);
    page.to(2500);
    page.to(2200);
    page.room(0);
    expect(page.grow()).toBe("went");
    // One that is read further up is left where it is.
    page.to(2560);
    page.room(300);
    page.pull(-900);
    page.release();
    page.room(0);
    expect(page.grow()).toBe("stayed");
  });

  it("goes to its end as the keyboard goes, where more was written on the way", async () => {
    const page = await chat();
    page.room(300);
    page.to(2500);
    page.to(2400);
    page.grow(200);
    page.to(2200);
    expect(page.room(0)).toBe("went");
    page.to(2400);
    expect(page.grow()).toBe("went");
    // Where the person let go of it long before, it stays with them.
    page.room(300);
    page.wait(3000);
    page.to(1200);
    page.wait(3000);
    expect(page.room(0)).toBe("stayed");
    expect(page.grow()).toBe("stayed");
  });

  it("stays with a card that comes over the composer, whatever the list makes of it", async () => {
    jest.useFakeTimers({ doNotFake: ["Date"] });
    const page = await chat();
    page.room(300);
    page.to(2100);
    expect(page.away()).toBe(false);
    expect(page.still()).toBe("went");
    page.to(2500);
    expect(page.grow(20)).toBe("went");
    page.to(2520);
    expect(page.still()).toBe("stayed");
    // The list first, then the room.
    page.wait(3000);
    page.to(2000);
    page.room(500);
    expect(page.still()).toBe("went");
    // Never under a finger.
    page.to(2720);
    page.room(600);
    page.pull(-300);
    expect(page.still()).toBe("stayed");
    jest.useRealTimers();
  });

  it("comes back from past its end, where a keyboard went before it had come", async () => {
    const page = await chat();
    page.room(300);
    page.to(2500);
    // An iPhone slides it down by itself.
    expect(page.room(0)).toBe(Platform.OS === "android" ? "went" : "stayed");
    page.to(2200);
    page.room(40);
    page.to(2240);
    page.to(2200);
    expect(page.room(0)).toBe("stayed");
  });

  it("follows again near the end, and not on the way there", async () => {
    const page = await chat();
    page.pull(-900);
    page.fling(200, 200);
    expect(page.grow()).toBe("stayed");
    page.pull(100);
    page.fling(430);
    expect(page.grow()).toBe("went");
  });

  it("counts the room the keyboard and the composer take", async () => {
    const page = await chat();
    page.room(300);
    page.to(2500);
    page.pull(-280);
    page.release();
    expect(page.grow()).toBe("stayed");
  });

  it("stands still as something is unfolded at its end, and follows again once it is folded", async () => {
    const page = await chat();
    page.hold();
    expect(page.grow(500)).toBe("stayed");
    expect(page.grow()).toBe("stayed");
    page.hold();
    page.grow(-560);
    page.to(2200);
    expect(page.grow()).toBe("went");
  });

  it("stands still until all of what was unfolded is read, however little of it is there at first", async () => {
    const page = await chat();
    let reads = true;
    page.hold(() => reads);
    expect(page.grow(34)).toBe("stayed");
    reads = false;
    expect(page.grow(600)).toBe("stayed");
    expect(page.grow()).toBe("stayed");
    // The person's own way to the end is theirs, whatever is read still.
    page.hold(() => true);
    page.take();
    expect(page.grow()).toBe("slid");
  });

  it("goes on following where what was unfolded is a line or less", async () => {
    const page = await chat();
    page.hold();
    page.grow(20);
    expect(page.grow()).toBe("went");
  });

  it("slides to what was just sent, wherever it stood", async () => {
    const page = await chat();
    page.to(200);
    page.take();
    expect(page.grow()).toBe("slid");
    // The slide itself, over what a row's height was guessed at.
    page.to(2100);
    expect(page.grow()).toBe("slid");
    clock += 1000;
    expect(page.grow()).toBe("went");
  });

  it("tells once it was let go of for a moment, and at once as it follows again", async () => {
    jest.useFakeTimers({ doNotFake: ["Date"] });
    const page = await chat();
    page.pull(-300);
    expect(page.away()).toBe(false);
    page.to(2200);
    jest.advanceTimersByTime(1000);
    expect(page.away()).toBe(false);
    page.pull(-300);
    jest.advanceTimersByTime(300);
    expect(page.away()).toBe(true);
    page.take();
    expect(page.away()).toBe(false);
    page.hold();
    page.grow(500);
    jest.advanceTimersByTime(300);
    expect(page.away()).toBe(true);
    jest.useRealTimers();
  });
});
