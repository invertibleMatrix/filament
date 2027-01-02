// A chat stays at its end as more is written, by the desktop's rule (shouldFollow): a scroll upward is you reading, and
// near the end you follow again. A finger that pulls up lets go at once, near the end too: words that come ten times a
// second would else take the page back out of the hand.
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Platform, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";
import type { FlashListRef } from "@shopify/flash-list";
import { AT_END_PX, shouldFollow } from "../../../src/ui/harness/lib/labels.js";
import { createStore, type Reads } from "../store/store";
import type { RiderProps } from "./Rider";

/** How long the page slides to what was just sent; what grows meanwhile is slid to as well, not jumped to. */
const SLIDE = 400;
/** Let go for this long, it has a way back: not at every pull that comes to its end again. */
const AWAY = 250;
/** The page is done within this with what a keyboard, a card or the composer makes of its room. */
const MAKES_ROOM = 1000;
/** Nothing has come for this long: longer than a slide. */
const STILL = 500;

export function useFollow<T>(list: RefObject<FlashListRef<T> | null>) {
  const now = useRef({ following: true, held: false, still: null as (() => boolean) | null, y: 0, tall: 0, high: 0, below: 0, slides: 0, own: Infinity, lost: -Infinity, room: -Infinity }).current;
  const follow = useMemo(() => {
    const away = createStore({ on: false });
    let soon: ReturnType<typeof setTimeout> | undefined;
    let later: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      clearTimeout(soon);
      if (now.following) away.set({ on: false });
      else soon = setTimeout(() => away.set({ on: true }), AWAY);
    };
    const under = () => now.high + now.below - now.tall - now.y;
    /** The list and the keyboard put the page where its end was as they began: once both are still, it is at its end. */
    const settle = () => {
      clearTimeout(later);
      later = setTimeout(() => {
        if (now.following && !now.held && !now.still && (under() > AT_END_PX || pastEnd())) toEnd(false);
      }, STILL);
    };
    /** An iPhone slides the page back from there by itself. */
    const pastEnd = () => Platform.OS === "android" && under() < -1;
    const judge = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>, pulls = now.held) => {
      const up = contentOffset.y < now.y;
      now.y = contentOffset.y;
      now.tall = layoutMeasurement.height;
      now.high = contentSize.height;
      // The list finds its end in a few steps, up and down: none of them is the person's.
      if (!now.held && Date.now() < now.own) return;
      // The composer and the keyboard take room under the end that the page does not count.
      const was = now.following;
      now.following = !(pulls && up) && shouldFollow(under(), was, up);
      if (was && !now.following && !now.held) {
        // Room was just made under it: that moved it, not the person.
        if (Date.now() - now.room <= MAKES_ROOM) {
          now.following = true;
          return settle();
        }
        now.lost = Date.now();
      }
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
          } else if (now.following) {
            toEnd(Date.now() < now.slides);
            settle();
          }
        },
      },
      gone: () => {
        clearTimeout(soon);
        clearTimeout(later);
      },
      /** It was scrolled up from its end. */
      away: away as Reads<{ on: boolean }>,
      onContentInsetChange: ((room) => {
        if (room.bottom === now.below) return;
        const less = room.bottom < now.below;
        now.below = room.bottom;
        now.room = Date.now();
        if (now.held) return;
        // As the keyboard goes the page comes down with it, and Android tells of that first: it is at its end all the
        // same, or over what was written on the way.
        if (!now.following) {
          if (!(less && under() <= AT_END_PX) && Date.now() - now.lost > MAKES_ROOM) return;
          now.following = true;
          tell();
        }
        // A keyboard let go of while it still came takes its room with it on Android, and leaves the page past its end.
        if (less && (under() > AT_END_PX || pastEnd())) toEnd(false);
        settle();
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
  useEffect(() => follow.gone, [follow]);
  return follow;
}
