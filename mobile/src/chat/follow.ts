// A chat stays at its end as more is written, by the desktop's rule (shouldFollow): a scroll upward is you reading, and
// near the end you follow again. A finger that pulls up lets go at once, near the end too: words that come ten times a
// second would else take the page back out of the hand.
import { useMemo, useRef, type RefObject } from "react";
import { Platform, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";
import type { FlashListRef } from "@shopify/flash-list";
import { AT_END_PX, shouldFollow } from "../../../src/ui/harness/lib/labels.js";
import { createStore, type Reads } from "../store/store";
import type { RiderProps } from "./Rider";

/** How long the page slides to what was just sent; what grows meanwhile is slid to as well, not jumped to. */
const SLIDE = 400;
/** Let go for this long, it has a way back: not at every pull that comes to its end again. */
const AWAY = 250;
/** A keyboard is gone within this, from the first the page tells of it. */
const GOING = 1000;

export function useFollow<T>(list: RefObject<FlashListRef<T> | null>) {
  const now = useRef({ following: true, held: false, still: null as (() => boolean) | null, y: 0, tall: 0, high: 0, below: 0, slides: 0, own: Infinity, lost: -Infinity }).current;
  return useMemo(() => {
    const away = createStore({ on: false });
    let soon: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      clearTimeout(soon);
      if (now.following) away.set({ on: false });
      else soon = setTimeout(() => away.set({ on: true }), AWAY);
    };
    const judge = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>, pulls = now.held) => {
      const up = contentOffset.y < now.y;
      now.y = contentOffset.y;
      now.tall = layoutMeasurement.height;
      now.high = contentSize.height;
      // The list finds its end in a few steps, up and down: none of them is the person's.
      if (!now.held && Date.now() < now.own) return;
      // The composer and the keyboard take room under the end that the page does not count.
      const left = contentSize.height + now.below - layoutMeasurement.height - contentOffset.y;
      const was = now.following;
      now.following = !(pulls && up) && shouldFollow(left, was, up);
      if (was && !now.following && !now.held) now.lost = Date.now();
      if (was !== now.following) tell();
    };
    // Not the list's own way to its end: that goes by its last row, which what is written now can stand far under.
    const toEnd = (animated: boolean) => (list.current?.getNativeScrollRef() as ScrollViewInstance | null | undefined)?.scrollToEnd({ animated });
    const held = () => {
      now.held = true;
      now.still = null;
      now.lost = -Infinity;
    };
    const letGo = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      judge(event, false);
      now.held = false;
    };
    return {
      /** What the list and its scroller tell. */
      heard: {
        onScroll: judge,
        onScrollBeginDrag: held,
        onScrollEndDrag: letGo,
        onMomentumScrollBegin: held,
        onMomentumScrollEnd: letGo,
        onContentSizeChange: (_width: number, height: number) => {
          now.high = height;
          if (now.still) {
            const comes = now.still();
            now.following = !comes && height + now.below - now.tall - now.y <= AT_END_PX;
            if (!comes) now.still = null;
            tell();
          } else if (now.following) toEnd(Date.now() < now.slides);
        },
      },
      /** It was scrolled up from its end. */
      away: away as Reads<{ on: boolean }>,
      onContentInsetChange: ((room) => {
        const less = room.bottom < now.below;
        now.below = room.bottom;
        if (!less || now.held) return;
        const left = now.high + now.below - now.tall - now.y;
        // As the keyboard goes the page comes down with it, and Android tells of that first: it is at its end all the
        // same, or over what was written on the way.
        if (!now.following) {
          if (left > AT_END_PX && Date.now() - now.lost > GOING) return;
          now.following = true;
          tell();
          if (left > AT_END_PX) return toEnd(false);
        }
        // A keyboard let go of while it still came takes its room with it on Android, and leaves the page past its end.
        if (Platform.OS === "android" && left < -1) toEnd(false);
      }) satisfies RiderProps["onContentInsetChange"],
      /** What the person unfolds, or folds, opens where they pressed it: at the chat's end too. `comes`: more of it is still being read. */
      hold: (comes: () => boolean = () => false) => { if (now.following) now.still = comes; },
      /** The chat stands: it opens at its end, and follows it. */
      opened: () => {
        now.own = Date.now() + SLIDE;
        if (now.following) toEnd(false);
      },
      /** It is shown elsewhere than at its end. */
      leave: () => {
        now.following = false;
        now.lost = -Infinity;
        now.still = null;
        now.own = Date.now() + SLIDE;
        tell();
      },
      /** Slides to the end and follows it, wherever the chat was scrolled to. */
      take: () => {
        now.following = true;
        now.still = null;
        now.own = now.slides = Date.now() + SLIDE;
        tell();
        toEnd(true);
      },
    };
  }, [list, now]);
}
