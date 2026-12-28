import { renderHook } from "@testing-library/react-native";
import { useFollow } from "../../src/chat/follow";

const PAGE = 800;
const chat = async () => {
  const scrollToEnd = jest.fn();
  const list = { current: { getNativeScrollRef: () => ({ scrollToEnd }) } };
  const { result } = await renderHook(() => useFollow(list as never));
  const { heard, onContentInsetChange, take } = result.current;
  let high = 3000;
  let y = high - PAGE;
  const event = () => ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: high }, layoutMeasurement: { width: 400, height: PAGE } } }) as never;
  const to = (next: number) => { y = next; heard.onScroll(event()); };
  to(y);
  return {
    to,
    /** What the finger does, from where the page stands. */
    pull: (...by: number[]) => { heard.onScrollBeginDrag(); for (const step of by) to(y + step); },
    release: () => heard.onScrollEndDrag(event()),
    fling: (...by: number[]) => { heard.onScrollEndDrag(event()); heard.onMomentumScrollBegin(); for (const step of by) to(y + step); heard.onMomentumScrollEnd(event()); },
    /** More is written; answers whether the page went to its end for it, and how. */
    grow: () => {
      scrollToEnd.mockClear();
      high += 60;
      heard.onContentSizeChange();
      return scrollToEnd.mock.calls.length ? (scrollToEnd.mock.calls[0][0].animated ? "slid" : "went") : "stayed";
    },
    room: (bottom: number) => onContentInsetChange({ top: 0, left: 0, right: 0, bottom }),
    take,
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

  it("slides to what was just sent, wherever it stood", async () => {
    const page = await chat();
    page.to(200);
    page.take();
    expect(page.grow()).toBe("slid");
    jest.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
    expect(page.grow()).toBe("went");
    jest.restoreAllMocks();
  });
});
