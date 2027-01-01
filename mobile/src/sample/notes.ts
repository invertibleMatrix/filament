// Notifications on made-up computers: the person is asked as a phone asks once, and one of the three has no push key.
import type { Notes } from "../../modules/filament-transport";

export function sampleNotes(): Notes {
  let may: "yes" | "ask" = "ask";
  return {
    mayTell: async () => may,
    askToTell: async () => { may = "yes"; return true; },
    tellMe: async (_, machine) => ({ status: 200, headers: {}, body: JSON.stringify({ ready: machine !== "srv" }), file: null }),
    notesStand: async () => {},
    chatShown: async () => {},
    noteOpened: async () => null,
    addListener: () => ({ remove() {} }),
  };
}
