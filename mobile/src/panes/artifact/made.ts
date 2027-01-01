// What a machine's agents made, asked of it for the page that shows one: where an artifact is shown from, a file of it to
// keep, a drawing's code. Each fails in words.
import type { Machine } from "../../../modules/filament-transport";
import type { Place } from "../../acts/changes";
import type { Reads } from "../../store/store";
import { Lost } from "../../wire/line";
import type { Wire } from "../../wire/wire";

export type Made = ReturnType<typeof createMade>;
/** A thing a chat made: the chat, the turn it was made in, null where that is not known, and its name there. */
export type Where = { place: Place; turn: number | null; piece: string };
/** A file on the phone, and what it is called. */
export type Kept = { uri: string; name: string };

export function createMade({ wire, machines, shows }: { wire: Pick<Wire, "at">; machines: Reads<{ all: readonly Machine[] | null }>; /** Whether this phone shows pages. */ shows: boolean }) {
  const nameOf = (id: string) => machines.get().all?.find((machine) => machine.id === id)?.name ?? "That computer";
  const at = (machine: string) => {
    const line = wire.at(machine);
    if (!line) throw new Error("This phone is not paired with that computer any more.");
    return line;
  };
  function lost(why: unknown, machine: string): never {
    if (!(why instanceof Lost)) throw why;
    const name = nameOf(machine);
    throw new Error(
      why.code === "unreachable" ? `${name} does not answer.`
      : why.code === "trust" ? `Another computer answers at ${name}'s address. Nothing was shown.`
      : why.code === "locked" || why.code === "unknown" ? `This phone lost its key to ${name}: pair again.`
      : why.code === "full" ? "The phone has no room for it."
      : `${name} was lost before it answered.`);
  }
  async function read(machine: string, path: string): Promise<any> {
    const { status, body } = await at(machine).request(`/api${path}`).catch((why) => lost(why, machine));
    let said: any = null;
    try {
      said = JSON.parse(body);
    } catch { /* what is no JSON says nothing */ }
    if (status !== 200) throw new Error(typeof said?.error === "string" ? said.error : `${nameOf(machine)} answered ${status}`);
    return said;
  }
  return {
    shows,
    /** Where an artifact is shown from, for the web view alone: whoever has the address reads the page. `v`: an old version. */
    async address(machine: string, name: string, v?: number): Promise<string> {
      if (!shows) throw new Error(`This phone cannot show it yet. It opens on ${nameOf(machine)}.`);
      const { url, status } = await at(machine).page(name, v).catch((why) => lost(why, machine));
      if (url) return url;
      throw new Error(status === 403 ? `${nameOf(machine)} does not show it to this phone.` : `${nameOf(machine)} shows its artifacts nowhere this phone reaches. There, look at Settings › Machines › On my network.`);
    },
    /** An artifact as a file: its page, or a .zip where files go with it. */
    async file(machine: string, name: string, v?: number): Promise<Kept> {
      const { status, file, headers, body } = await at(machine).request(`/api/artifacts/${encodeURIComponent(name)}/download${v ? `?v=${v}` : ""}`, { file: true, limit: 0 }).catch((why) => lost(why, machine));
      if (status !== 200 || !file) throw new Error(body && /"error"/.test(body) ? String(JSON.parse(body).error) : `${nameOf(machine)} answered ${status}`);
      return { uri: file, name: /filename="([^"/\\]+)"/.exec(headers["content-disposition"] ?? "")?.[1] ?? `${name}.html` };
    },
    /** A drawing's name and its code. `turn`: that it was made in; null where the chat's own list says it. */
    async drawing({ machine, chain }: Place, id: string, turn: number | null): Promise<{ title: string; code: string }> {
      const of = `/sessions/${encodeURIComponent(chain)}`;
      if (turn === null) {
        const one = (await read(machine, `${of}/made`))?.made?.find((made: any) => made.kind === "picture" && made.id === id);
        turn = one?.turn ?? null;
      }
      const said = await read(machine, `${of}${turn === null ? "" : `/turns/${turn}`}/visuals/${encodeURIComponent(id)}`);
      return { title: String(said?.title ?? ""), code: String(said?.code ?? "") };
    },
  };
}
