// A chat stays at its end as more is written, by the desktop's rule (shouldFollow): a scroll upward is you reading, and
// near the end you follow again. A finger that pulls up lets go at once, near the end too: words that come ten times a
// second would else take the page back out of the hand.
import { useMemo, useRef, type RefObject } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";
import type { FlashListRef } from "@shopify/flash-list";
import { shouldFollow } from "../../../src/ui/harness/lib/labels.js";
import type { RiderProps } from "./Rider";

/** How long the page slides to what was just sent; what grows meanwhile is slid to as well, not jumped to. */
const SLIDE = 400;

export function useFollow<T>(list: RefObject<FlashListRef<T> | null>) {
  const now = useRef({ following: true, held: false, y: 0, below: 0, slides: 0 }).current;
  return useMemo(() => {
    const judge = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => {
      const up = contentOffset.y < now.y;
      now.y = contentOffset.y;
      // The composer and the keyboard take room under the end that the page does not count.
      const left = contentSize.height + now.below - layoutMeasurement.height - contentOffset.y;
      now.following = !(now.held && up) && shouldFollow(left, now.following, up);
    };
    // Not the list's own way to its end: that goes by its last row, which what is written now can stand far under.
    const toEnd = (animated: boolean) => (list.current?.getNativeScrollRef() as ScrollViewInstance | null | undefined)?.scrollToEnd({ animated });
    const held = () => { now.held = true; };
    const letGo = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      now.held = false;
      judge(event);
    };
    return {
      /** What the list and its scroller tell. */
      heard: {
        onScroll: judge,
        onScrollBeginDrag: held,
        onScrollEndDrag: letGo,
        onMomentumScrollBegin: held,
        onMomentumScrollEnd: letGo,
        onContentSizeChange: () => {
          if (now.following) toEnd(Date.now() < now.slides);
        },
      },
      onContentInsetChange: ((room) => { now.below = room.bottom; }) satisfies RiderProps["onContentInsetChange"],
      /** Slides to the end and follows it, wherever the chat was scrolled to. */
      take: () => {
        now.following = true;
        now.slides = Date.now() + SLIDE;
        toEnd(true);
      },
    };
  }, [list, now]);
}
