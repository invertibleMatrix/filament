import { useEffect, useRef } from "react";
import { BackHandler } from "react-native";

/**
 * Android's Back, by button or by swipe. What opened last hears it first. `onBack` says whether it took it. While
 * `active` stays true its place in that order holds, however often `onBack` changes.
 */
export function useBack(active: boolean, onBack: () => boolean) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    if (!active) return;
    const heard = BackHandler.addEventListener("hardwareBackPress", () => latest.current());
    return () => heard.remove();
  }, [active]);
}
