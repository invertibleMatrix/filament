import { useTalks } from "../chat/talk";
import { Note, Wrong } from "../parts/Group";

/** In a sheet's place while the chat's machine has not said what it holds, and why it did not where that is known. */
export function Unread() {
  const why = useTalks((now) => now.why);
  return why ? <Wrong words={why} /> : <Note>Asking its computer…</Note>;
}
