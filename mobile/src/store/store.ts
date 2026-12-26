// What the app knows, held outside React. A part of the screen names the piece it draws and is drawn again when that
// piece is another one, and not otherwise: a chat's new step redraws its row and no list.
import { useSyncExternalStore } from "react";

export type Reads<T> = { get: () => T; subscribe: (heard: () => void) => () => void };
export type Store<T extends object> = Reads<T> & {
  /** Puts a changed copy in place. What did not change keeps its identity: that is how a row knows it stands. */
  set: (change: Partial<T> | ((now: T) => Partial<T>)) => void;
};

function listeners() {
  const heard = new Set<() => void>();
  return {
    tell: () => { for (const tell of [...heard]) tell(); },
    subscribe: (tell: () => void) => {
      heard.add(tell);
      return () => void heard.delete(tell);
    },
  };
}

export function createStore<T extends object>(first: T): Store<T> {
  let now = first;
  const { tell, subscribe } = listeners();
  return {
    get: () => now,
    set(change) {
      const next = typeof change === "function" ? change(now) : change;
      if ((Object.keys(next) as (keyof T)[]).every((key) => Object.is(next[key], now[key]))) return;
      now = { ...now, ...next };
      tell();
    },
    subscribe,
  };
}

/**
 * What is worked out of stores: once for each change of theirs, `work` being handed what it made before so that it can
 * hand back the same where nothing in it moved. While held it stands as it was, and catches up when let go.
 */
export function derive<R>(from: readonly Reads<unknown>[], work: (was: R | undefined) => R) {
  let made: R;
  let of: unknown[] | null = null;
  let held = false;
  const { tell, subscribe } = listeners();
  const get = () => {
    if (held && of) return made;
    const now = from.map((store) => store.get());
    if (!of || now.some((piece, i) => !Object.is(piece, of![i]))) {
      of = now;
      made = work(made);
    }
    return made;
  };
  return {
    get,
    subscribe(heard: () => void) {
      const stops = [subscribe(heard), ...from.map((store) => store.subscribe(() => { if (!held) heard(); }))];
      return () => stops.forEach((stop) => stop());
    },
    hold(on: boolean) {
      if (on === held) return;
      if (on) get();
      held = on;
      if (!on) tell();
    },
  };
}

/** The piece `pick` names. It must hand back the same thing while nothing changed: pick, do not build. */
export function useStore<T, P>(store: Reads<T>, pick: (now: T) => P): P {
  const read = () => pick(store.get());
  return useSyncExternalStore(store.subscribe, read, read);
}
