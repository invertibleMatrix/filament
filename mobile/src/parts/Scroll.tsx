import type { ComponentProps } from "react";
import { ScrollView } from "react-native-gesture-handler";
import { useReader } from "../move/reader";

/** What scrolls. A row in it lights up in the frame of the touch: Android alone would wait to see whether it is a scroll.
 *  It stays where it is as a text in it is touched, which takes the focus there; only a screen reader needs it brought. */
export function Scroll(props: ComponentProps<typeof ScrollView>) {
  const reads = useReader();
  return <ScrollView scrollsChildToFocus={reads} delaysChildPressedState={false} overScrollMode="never" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} {...props} />;
}
