import { GestureStateManager, useManualGesture } from "react-native-gesture-handler";

/**
 * Hears a finger come down, before anything has made up its mind about the touch, and is out of it at once: a listener
 * that stayed would keep every later touch waiting for it. `heard` is a worklet.
 */
export const useTouched = (heard: () => void) =>
  useManualGesture({
    onBegin: (e) => {
      heard();
      GestureStateManager.fail(e.handlerTag);
    },
  });
