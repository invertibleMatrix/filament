import { keptPrefs, prefsOnly } from "../../src/look/prefs";

it("keeps what was set for a machine for as long as that is paired", () => {
  const kept = jest.fn(async () => {});
  const since = { notes: { needs: false, finished: false }, notesOffered: false, noted: [] };
  // Written before sub-agents and notifications were remembered.
  const prefs = keptPrefs({ settings: { phone: { theme: "dark", haptics: false } }, set: kept });
  expect(prefs.get()).toEqual({ theme: "dark", haptics: false, workers: {}, ...since });
  const on = { account: "you@work", way: "share", model: "" } as const;
  prefs.set({ workers: { "pc/codex": on, "mac/codex": on } });
  kept.mockClear();
  prefsOnly(prefs, ["pc", "mac"]);
  expect(kept).not.toHaveBeenCalled();
  prefsOnly(prefs, ["pc"]);
  expect(kept).toHaveBeenLastCalledWith("phone", { theme: "dark", haptics: false, workers: { "pc/codex": on }, ...since });
});
