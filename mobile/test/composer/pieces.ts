// A phone's files in memory: what is picked, drawn and kept of it.
import type { Pieces } from "../../src/composer/attach";

/** `held`: each file by its address, as its words or its size. */
export function pieces(held: Record<string, string | number> = {}) {
  const own = new Map<string, string | number>();
  const drawn: string[] = [];
  let names = 0;
  const here: Pieces = {
    async draw(uri, type, to) {
      drawn.push(`${uri} ${type}${to ? ` ${to.width}x${to.height}` : ""}`);
      const size = to ? to.width * to.height : Number(held[uri]);
      held[`${uri}#${drawn.length}`] = size;
      return { uri: `${uri}#${drawn.length}`, type, size, width: to?.width ?? 4000, height: to?.height ?? 3000 };
    },
    async text(uri) {
      const said = held[uri] ?? own.get(uri.replace("own:", ""));
      if (typeof said !== "string") throw new Error("It is no text");
      return said;
    },
    async keep(from, ending) {
      const name = `${++names}.${ending}`;
      own.set(name, "text" in from ? from.text : held[from.uri]!);
      return name;
    },
    at: (file) => (own.has(file) ? `own:${file}` : null),
    only(files) { for (const name of own.keys()) if (!files.includes(name)) own.delete(name); },
  };
  return { here, own, drawn };
}
