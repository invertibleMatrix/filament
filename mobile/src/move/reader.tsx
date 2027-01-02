// Where a screen reader is as layers come and go: what gets in front is read from its name on, and what was under it goes
// on from what was pressed there. Neither system knows of either by itself, the app being one screen to them.
import { createContext, use, useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { AccessibilityInfo, type HostInstance } from "react-native";

/** Once what slides in stands. */
const STANDS = 450;
let reads = false;
const heard = new Set<() => void>();
let listens = false;
let pressed: HostInstance | null = null;
let asked: { in: boolean; timer: ReturnType<typeof setTimeout> } | undefined;

function listen() {
  if (listens) return;
  listens = true;
  const told = (now: boolean) => {
    reads = now;
    for (const hears of heard) hears();
  };
  void AccessibilityInfo.isScreenReaderEnabled().then(told);
  AccessibilityInfo.addEventListener("screenReaderChanged", told);
}
function hear(onChange: () => void) {
  listen();
  heard.add(onChange);
  return () => void heard.delete(onChange);
}
/** Whether a screen reader reads the screen to the person. */
export const useReader = () => useSyncExternalStore(hear, () => reads);

/** Read out now, after what is being read. */
export function say(words: string) {
  AccessibilityInfo.announceForAccessibilityWithOptions(words, { queue: true });
}
/** What comes quickly one after another is read once it rests. */
const RESTS = 350;
/** Read out as it comes and as it changes, wherever the reader is: a live region is Android's alone. `from`: it is known as it opens, and only what it becomes is news. */
export function useSays(words: string, from?: "then") {
  const last = useRef(from ? words : "");
  useEffect(() => {
    if (words === last.current) return;
    const timer = setTimeout(() => {
      last.current = words;
      if (words && reads) say(words);
    }, RESTS);
    return () => clearTimeout(timer);
  }, [words]);
}

/** To one of them, soon. What comes in goes before what something else left, where one press does both. */
function goTo(find: () => HostInstance | null | undefined, comesIn: boolean) {
  if (!reads || (asked?.in && !comesIn)) return;
  clearTimeout(asked?.timer);
  asked = {
    in: comesIn,
    timer: setTimeout(() => {
      asked = undefined;
      const host = find();
      if (host) AccessibilityInfo.sendAccessibilityEvent(host, "focus");
    }, STANDS),
  };
}

type Layer = { add: (host: HostInstance, names: boolean) => () => void; /** What is pressed in it is gone with it. */ passing: boolean };
const Current = createContext<Layer | null>(null);

/** What a layer has to begin at: its name, else the first thing to press. */
function useLayer(passing: boolean) {
  return useMemo(() => {
    const names = new Set<HostInstance>();
    const rest = new Set<HostInstance>();
    const layer: Layer = {
      passing,
      add: (host, isName) => {
        const of = isName ? names : rest;
        of.add(host);
        return () => of.delete(host);
      },
    };
    const has = (host: HostInstance | null) => !!host && (names.has(host) || rest.has(host));
    return { layer, has, first: () => [...names][0] ?? [...rest][0] };
  }, [passing]);
}

/**
 * A page, a sheet or a menu. `again`: it gets in front as what lay over it goes, so it is read on from where it was.
 * `passing`: a menu, whose own rows are no place to come back to. `name`: with another one it is another step of it, read anew.
 */
export function Front({ here, again = false, passing = false, name, children }: { here: boolean; again?: boolean; passing?: boolean; name?: string; children: ReactNode }) {
  const { layer, has, first } = useLayer(passing);
  const was = useRef(false);
  const named = useRef(name);
  const left = useRef<HostInstance | null>(null);
  useEffect(listen, []);
  useEffect(() => {
    if (here === was.current) return;
    was.current = here;
    if (!here) left.current = has(pressed) ? pressed : null;
    else goTo(() => (again && has(left.current) ? left.current : first()), true);
  }, [here, again, has, first]);
  useEffect(() => {
    if (name === named.current) return;
    named.current = name;
    if (was.current) goTo(first, true);
  }, [name, first]);
  return <Current value={layer}>{children}</Current>;
}

/** What lies under a layer is read on from what was pressed in it, once the layer goes. */
export function useLeft(covered: boolean) {
  const left = useRef<HostInstance | null>(null);
  const was = useRef(false);
  useEffect(() => {
    if (covered === was.current) return;
    was.current = covered;
    if (covered) left.current = pressed;
    else goTo(() => left.current, false);
  }, [covered]);
}

/** What a layer may begin at, by its ref. `names`: it is the layer's name. `press`: it is being pressed. */
export function useStop<T>(names: boolean, ref?: Ref<T>) {
  const layer = use(Current);
  const own = useRef<HostInstance | null>(null);
  const set = useCallback((node: T | null) => {
    own.current = node as unknown as HostInstance | null;
    const clean = typeof ref === "function" ? ref(node) : undefined;
    if (ref && typeof ref === "object") ref.current = node;
    const off = node ? layer?.add(node as unknown as HostInstance, names) : undefined;
    return () => {
      off?.();
      own.current = null;
      if (typeof clean === "function") clean();
      else if (typeof ref === "function") ref(null);
      else if (ref) ref.current = null;
    };
  }, [layer, names, ref]);
  const press = useCallback(() => {
    if (!layer?.passing) pressed = own.current;
  }, [layer]);
  return { ref: set, press };
}
