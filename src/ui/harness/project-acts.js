// @ts-check
// What a project's menu in the left bar does (lib/bar-menus.js): its Space made, deleted and brought back, the project
// archived or deleted. Each is asked about and told in the same words for a project of this computer's and for one
// another machine has, and done where the project is: by this computer's routes (`askHere`), or by the desktop app's
// operations there (`askThere`, desktop/lib/desk.js `OPS`).
import { api } from "./lib/api.js";
import { backWords } from "./lib/space-view.js";
import { confirmDialog, toast } from "./lib/ui.js";

/** @typedef {"archive" | "goes" | "delete" | "space-make" | "space-delete" | "space-back"} ProjectOp */
/** One of them done where the project is: its answer, or a refusal thrown in its words. @typedef {(op: ProjectOp) => Promise<any>} AskProject */

/** Each one's route here, by the project's id. @type {Record<ProjectOp, (id: string) => [string, any?]>} */
const HERE = {
  archive: (id) => [`/memory/projects/${id}/archive`, { method: "POST", body: { archived: true } }],
  goes: (id) => [`/space/${id}/goes`],
  delete: (id) => [`/memory/projects/${id}/delete`, { method: "POST" }],
  "space-make": (id) => [`/space/${id}`, { method: "POST" }],
  "space-delete": (id) => [`/space/${id}`, { method: "DELETE" }],
  "space-back": (id) => [`/space/${id}/back`, { method: "POST" }],
};
/** @param {string} id @returns {AskProject} */
export const askHere = (id) => (op) => api(...HERE[op](encodeURIComponent(id)));

/**
 * @param {{ name: string }} machine @param {string} id  the project's there @param {(p: any) => Promise<any>} call  the app's (`filamentMachines.call`)
 * @returns {AskProject}
 */
export const askThere = (machine, id, call) => async (op) => {
  const a = await call({ op: op.startsWith("space-") ? op : `project-${op}`, machine: /** @type {any} */ (machine).id, project: id });
  if (!a?.ok) throw new Error(a?.words || `${machine.name} did not answer`);
  return a.json;
};

/**
 * @param {{ name: string, on?: string }} p  `on`: the machine that has it; "" for this computer
 * @param {{ ask: AskProject, say: (words: string, kind?: string) => void, open: () => void, spaces: () => unknown, moved: () => unknown, gone?: () => void }} o
 *   `open`: its Space's page opened; `spaces`, `moved`: its Space, or the project, moved: read again; `gone`: it is deleted
 */
export function projectActs({ name, on = "" }, { ask, say, open, spaces, moved, gone }) {
  const there = on ? ` on ${on}` : "";
  const itIsOn = on ? `It is on ${on}.` : "";
  /** @param {() => Promise<unknown>} act */
  const said = (act) => () => void act().catch((/** @type {any} */ e) => say(String(e?.message || e), "err"));

  /** Bring back its Space: as it was when it was deleted, opened — not by the delete's Undo, which stays where it was. @param {boolean} opens */
  const back = (opens) => said(async () => {
    const got = await ask("space-back");
    say(backWords(`${name}'s Space is back`, got?.takenOut));
    await spaces();
    if (opens) open();
  });
  return {
    openSpace: open,
    /** Make a Space (10-29): made — with its old board's tasks, where it had a Space before —, its row in the bar, opened. */
    makeSpace: said(async () => {
      const n = Number((await ask("space-make"))?.tasks) || 0;
      say(n ? `${name}'s Space is made: ${n} task${n === 1 ? "" : "s"} came back from its old board` : `${name}'s Space is made`);
      await spaces();
      open();
    }),
    bringBack: back(true),
    /** Delete Space… (10-29): what it holds said first, and that Bring back has it for 30 days; the project and its chats stay. */
    deleteSpace: said(async () => {
      const goes = String((await ask("goes").catch(() => null))?.words || "");
      const description = [
        itIsOn,
        goes.replace(/^Its Space goes too: /, "It holds "),
        "Its routines and kept dashboards stop, a button running in one too; the project and its chats stay, and its chats have no space tool from their next message.",
        "Bring it back as it was from the project's menu, for 30 days.",
      ].filter(Boolean).join(" ");
      if (!(await confirmDialog({ title: `Delete ${name}'s Space?`, description, confirmLabel: "Delete Space", destructive: true }))) return;
      await ask("space-delete");
      toast(`${name}'s Space is deleted: Bring back has it for 30 days, in the project's menu`, "", { action: { label: "Undo", title: "Bring it back as it was", onClick: back(false) } });
      void spaces();
    }),
    archive: said(async () => {
      await ask("archive");
      say(`Project archived${there}: its chats stay in the archive, and nothing in it runs by itself until you bring it back`);
      moved();
    }),
    remove: said(async () => {
      // Its Space goes with it, said before the press (HarnessV4_SpacesPlugins_Plan A5): nothing when nobody used it.
      const goes = await ask("goes").catch(() => null);
      const description = [itIsOn, "Every session under it, their turns, learned items and its dossier go with it.", goes?.words, "The folder and its files stay.", goes?.kept, "This cannot be undone."].filter(Boolean).join(" ");
      if (!(await confirmDialog({ title: "Delete this project?", description, confirmLabel: "Delete", destructive: true }))) return;
      await ask("delete");
      gone?.();
      say(`Project deleted${there}`);
      moved();
    }),
  };
}
