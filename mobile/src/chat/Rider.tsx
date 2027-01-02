import type { ComponentProps } from "react";
import { KeyboardChatScrollView } from "react-native-keyboard-controller";
import { useReader } from "../move/reader";

export type RiderProps = ComponentProps<typeof KeyboardChatScrollView>;
/** The scroller of a chat: its end goes up with the keyboard and with the composer, in their frame. */
export function Rider(props: RiderProps) {
  // Android brings into sight what takes its focus. A text takes it at a touch, and a long one moved the chat so; a screen
  // reader needs it for what it comes to.
  const reads = useReader();
  return <KeyboardChatScrollView {...props} scrollsChildToFocus={reads} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" overScrollMode="never" showsVerticalScrollIndicator={false} />;
}
