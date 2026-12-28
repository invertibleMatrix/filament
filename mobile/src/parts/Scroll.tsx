import type { ComponentProps } from "react";
import { ScrollView } from "react-native-gesture-handler";

/** What scrolls. A row in it lights up in the frame of the touch: Android alone would wait to see whether it is a scroll. */
export function Scroll(props: ComponentProps<typeof ScrollView>) {
  return <ScrollView delaysChildPressedState={false} overScrollMode="never" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} {...props} />;
}
