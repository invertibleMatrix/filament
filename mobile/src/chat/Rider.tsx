import type { ComponentProps } from "react";
import { KeyboardChatScrollView } from "react-native-keyboard-controller";

export type RiderProps = ComponentProps<typeof KeyboardChatScrollView>;
/** The scroller of a chat: its end goes up with the keyboard and with the composer, in their frame. */
export const Rider = (props: RiderProps) => (
  <KeyboardChatScrollView {...props} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" overScrollMode="never" showsVerticalScrollIndicator={false} />
);
