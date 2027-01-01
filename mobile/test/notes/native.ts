// The phone's own side of notifications as a test holds it: allowed, every machine ready, nothing pressed.
import type { Notes } from "../../modules/filament-transport";

export type Over = Partial<Notes>;
export const reply = (body: unknown, status = 200) => ({ status, headers: {}, body: JSON.stringify(body), file: null });
export function nativeOf(over: Over = {}) {
  let hear = () => {};
  return {
    mayTell: jest.fn(over.mayTell ?? (async () => "yes")), askToTell: jest.fn(over.askToTell ?? (async () => true)), tellMe: jest.fn(over.tellMe ?? (async () => reply({ ready: true }))),
    notesStand: jest.fn(async (_machine: string, _ids: readonly string[]) => {}), chatShown: jest.fn(async (_chat: string) => {}), noteOpened: jest.fn(over.noteOpened ?? (async () => null)),
    addListener: jest.fn((_name: "note", listener: () => void) => { hear = listener; return { remove() {} }; }),
    /** One was pressed. */
    press: () => hear(),
  } satisfies Notes & { press: () => void };
}
