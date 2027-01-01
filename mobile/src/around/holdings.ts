// What a machine's Library holds, as rows to read: each page's lists, grouped as the desktop's page groups them.
import { markOf } from "../../../src/ui/harness/lib/artifacts.js";
import { cardIcon, cardTone } from "../../../src/ui/harness/lib/card-look.js";
import { listedSkills, sessionAge } from "../../../src/ui/harness/lib/labels.js";
import type { LIBRARY_COUNTS } from "../../../src/ui/harness/lib/library-rows.js";
import type { Tone } from "../look/colors";
import type { IconName } from "../look/shapes";

export type Entry = { key: string; name: string; words: string; icon: IconName; tone: Tone; value?: string; /** An artifact, by its name: a press shows it. */ artifact?: string };
export type Group = { name: string; entries: Entry[] };

const all = (list: unknown) => (Array.isArray(list) ? (list as any[]) : []);
const byName = (a: any, b: any) => String(a.name).localeCompare(String(b.name));
const agent = (card: any): Entry => ({ key: card.tag, name: String(card.name), words: [`@${card.tag}`, card.goodFor].filter(Boolean).join(" · "), icon: cardIcon(card) as IconName, tone: cardTone(card) as Tone });
const skill = (icon: IconName, tone: Tone) => (one: any): Entry => ({ key: one.name, name: String(one.name), words: String(one.description || ""), icon, tone });
const scope = (icon: IconName, tone: Tone) => (one: any): Entry => ({ key: one.project ?? "", name: String(one.name), words: "", icon, tone, value: String(one.claims || 0) });
const connector = (one: any, words: string): Entry => ({ key: `connector ${one.name}`, name: String(one.name), words, icon: "cable", tone: "teal" });

/** Each page's groups, of what its lists answered, in the order `LIBRARY_COUNTS` reads them. */
export const GROUPS: Readonly<Record<keyof typeof LIBRARY_COUNTS, (...said: any[]) => Group[]>> = {
  agents(said) {
    const cards = [...all(said.saved), ...all(said.shipped), ...all(said.plugins)];
    return [
      { name: "Orchestrators", entries: cards.filter((card) => card.meta).map(agent) },
      { name: "Worker agents", entries: cards.filter((card) => !card.meta).map(agent) },
    ];
  },
  skills(said) {
    const skills = listedSkills(all(said.skills)).sort(byName);
    const ships = (one: any) => one.kind === "shipped" || one.kind === "pack";
    return [
      { name: "Yours", entries: skills.filter((one) => !ships(one)).map(skill("wandSparkles", "purple")) },
      { name: "From a pack", entries: skills.filter((one) => one.kind === "pack").map(skill("package", "orange")) },
      { name: "Comes with Filament", entries: skills.filter((one) => one.kind === "shipped").map(skill("bookOpen", "blue")) },
    ];
  },
  memory(said) {
    const scopes = all(said.scopes);
    return [
      { name: "In every project", entries: scopes.filter((one) => one.project === null).map(scope("globe", "blue")) },
      { name: "Projects", entries: scopes.filter((one) => one.project !== null && (!one.archived || one.claims)).map(scope("folder", "yellow")) },
    ];
  },
  plugins(installed, everywhere, where) {
    const places = new Map(all(where.places).map((place) => [place.place, String(place.label ?? place.name ?? "")]));
    return [
      { name: "Connectors", entries: [
        ...all(everywhere.servers).filter((one) => one && !one.plugin && !one.orphan).map((one) => connector(one, one.on === false ? "Off" : "In every chat")),
        ...all(where.held).map((one) => connector(one, one.places.length === 1 ? `Only in ${places.get(one.places[0]) || "one place"}` : `Only in ${one.places.length} places`)),
      ].sort(byName) },
      { name: "Plugins", entries: all(installed.plugins).map((one): Entry => ({ key: `plugin ${one.id}`, name: String(one.title || one.name), words: String(one.description || ""), icon: "puzzle", tone: "pink" })) },
    ];
  },
  artifacts(said) {
    return [{ name: "", entries: all(said.artifacts).map((one): Entry => ({ key: one.name, name: String(one.title), words: String(one.description || ""), icon: markOf(one.icon) as IconName, tone: "indigo", artifact: String(one.name), value: one.updatedAt ? sessionAge(new Date(one.updatedAt).toISOString()) : "" })) }];
  },
};
