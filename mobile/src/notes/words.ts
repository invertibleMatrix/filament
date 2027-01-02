// What the person reads of notifications.
import { andList } from "../../../src/ui/harness/lib/labels.js";
import type { Took } from "./notes";

/** Which machines tell this phone nothing though they were asked to, and what that takes. Null where all do, as far as is known. */
export function lacking(took: Readonly<Record<string, Took>>, machines: readonly { id: string; name: string }[]) {
  const of = (how: Took) => machines.filter(({ id }) => took[id] === how).map(({ name }) => name);
  const [key, old] = [of("key"), of("old")];
  return [
    key.length && `${andList(key)} can’t notify this iPhone yet. Update Filament there, or add your own Apple push key in its Settings › Machines.`,
    old.length && `${andList(old)} ${old.length > 1 ? "need" : "needs"} a newer Filament for notifications.`,
  ].filter(Boolean).join(" ") || null;
}
