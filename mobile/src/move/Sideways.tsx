import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";
import { usePages } from "./Pages";
import { useTouched } from "./touched";

/** What scrolls sideways inside a page: code, tabs. It goes to its end first; from there the same swipe turns the page. */
export function Sideways({ children, style, inside }: { children: ReactNode; style?: StyleProp<ViewStyle>; inside?: StyleProp<ViewStyle> }) {
  const { room } = usePages();
  const x = useSharedValue(0);
  const wide = useSharedValue(0);
  const seen = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
  });
  // The touch reaches what lies deepest first: the page asks once the finger has moved.
  const touch = useTouched(() => {
    "worklet";
    room.value = { back: x.value > 1, on: x.value < wide.value - seen.value - 1 };
  });
  return (
    <GestureDetector gesture={touch} touchAction="auto">
      <Animated.ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        bounces={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onLayout={(e) => { seen.value = e.nativeEvent.layout.width; }}
        onContentSizeChange={(width) => { wide.value = width; }}
        style={style}
        contentContainerStyle={inside}
      >
        {children}
      </Animated.ScrollView>
    </GestureDetector>
  );
}
