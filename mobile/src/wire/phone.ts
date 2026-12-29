// What the phone itself says that a connection must know: the app came into sight or left it, and the network changed.
import { AppState } from "react-native";
import { addNetworkStateListener } from "expo-network";

export type Phone = {
  /** Told whether the app is in sight, now and as it moves. */
  sight: (heard: (shown: boolean) => void) => () => void;
  /** When the person last touched the app, or brought it into sight. */
  touchedAt: () => number;
  network: (heard: () => void) => () => void;
};

let lastTouch = Date.now();
/** The person touched the app. */
export const touched = () => { lastTouch = Date.now(); };

export const phone: Phone = {
  touchedAt: () => lastTouch,
  sight(heard) {
    let shown = false;
    // "inactive" is iOS with its own shade or the app list drawn over the app: still in sight.
    const say = (state?: string | null) => {
      const now = state !== "background";
      if (now && !shown) touched();
      shown = now;
      heard(now);
    };
    say(AppState.currentState);
    const listener = AppState.addEventListener("change", say);
    return () => listener.remove();
  },
  network(heard) {
    // Android tells of every small thing about a network, its strength too.
    let was = "";
    const listener = addNetworkStateListener(({ type, isConnected, isInternetReachable }) => {
      const now = `${type} ${isConnected} ${isInternetReachable}`;
      if (now !== was && isConnected !== false) heard();
      was = now;
    });
    return () => listener.remove();
  },
};
