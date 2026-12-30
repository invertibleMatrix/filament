// What a chat's next message runs on and what it may do, of what its machine says of its models, its accounts, the
// person's agents and the chat's own settings: read, and changed, by the desktop's own rules for each (lib/families.js,
// lib/tuning.js, lib/model-picks.js, lib/modes.js, lib/meta-switch.js). Pure: chat/Setup.tsx reads and writes.
import type { AgentRow } from "../../../src/ui/lib/accounts.js";
import { sourceNames } from "../../../src/ui/lib/providers.js";
import { cardIcon, cardTone, tagOf } from "../../../src/ui/harness/lib/card-look.js";
import { familyName, locate, planReset, planWrite, prettyModel, priceLine, tuningFace, type Family, type Tuning } from "../../../src/ui/harness/lib/families.js";
import { leftWords, rowNames } from "../../../src/ui/harness/lib/fallback-words.js";
import { orderPatch, rowTuning, type AccountChoice, type Target } from "../../../src/ui/harness/lib/fallback-chat.js";
import { sourceOfKnob, sourceWords } from "../../../src/ui/harness/lib/labels.js";
import { chipLabelOf, familyOn, machinesOf, pickerOf, shownName, wentOnto } from "../../../src/ui/harness/lib/model-picks.js";
import { MODES as DESKTOP, READ_ONLY, readingWords, type RuleRow } from "../../../src/ui/harness/lib/modes.js";
import { NO_TUNING, carried, splitEffortLane, tuningSet } from "../../../src/ui/harness/lib/tuning.js";
import { settingsRead, viewSettingsOf } from "../../../src/ui/harness/view-settings.js";
import type { Change, Doc } from "../acts/settings";
import type { Tone } from "../look/colors";
import type { RanOn } from "../look/Mark";
import type { IconName } from "../look/shapes";

export type { Family, RuleRow, Tuning };
export type Mode = "read-only" | "edit" | "ask" | "auto";
/** The four modes, with the desktop's words. */
export const MODES = DESKTOP.map(({ id, label, icon, tone, desc }) => ({ id: id as Mode, label, icon: icon as IconName, tone: /sys-(\w+)/.exec(tone)![1] as Tone, about: desc }));

/** A saved agent the chat can run as: an orchestrator (`meta`), or one of the person's own. `gone`: the Library has none of its tag. */
export type Card = { tag: string; name: string; meta: boolean; icon: IconName; tone: Tone; gone: boolean; raw: any };
/** What a machine says its chats can run on. */
export type Book = { models: any[]; families: Family[]; accounts: AgentRow[]; machines: ReturnType<typeof machinesOf>; cards: Card[] | null };
export type Picks = ReturnType<typeof pickerOf>;

const cardOf = (raw: any): Card => ({ tag: tagOf(raw.tag), name: String(raw.name || raw.tag), meta: !!raw.meta, icon: cardIcon(raw) as IconName, tone: cardTone(raw) as Tone, gone: false, raw });
/** Of the machine's answers to `/models`, `/agent-accounts`, `/upstreams` and `/agents`, each undefined until it came. */
export function bookOf(models: any, accounts: any, upstreams: any, agents: any): Book {
  const names = sourceNames(upstreams?.upstreams);
  return {
    models: (models?.models ?? []).map((one: any) => (names.has(one.upstream) ? { ...one, upstreamName: names.get(one.upstream) } : one)),
    families: models?.families ?? [], accounts: accounts?.agents ?? [], machines: machinesOf(upstreams?.upstreams, models?.upstreams),
    cards: agents ? [...(agents.shipped ?? []), ...(agents.saved ?? [])].map(cardOf) : null,
  };
}
export const picksOf = ({ cards, ...book }: Book): Picks =>
  pickerOf({ ...book, orchestrators: (cards ?? []).filter((card) => card.meta).map(({ raw }) => raw), custom: (cards ?? []).filter((card) => !card.meta).map(({ raw }) => raw) });

export type Setup = {
  /** Whose mark its model wears. */
  on: RanOn;
  model: string;
  name: string;
  /** Its name as the bar has room for it, after the agent's the chat runs as, and with where it went on by itself. */
  short: string;
  /** The agent of the person's that the chat runs as; null for a standard one. */
  card: Card | null;
  /** What it can be tuned for, and how it is; null where nothing is known to tune. */
  family: Family | null;
  tuning: Tuning;
  face: ReturnType<typeof tuningFace>;
  /** Where its level comes from, in words. */
  from: string;
  /** Under its name: whose plan pays with what is left of it, or what it costs. */
  paid: string;
  /** Null until its machine says it. */
  mode: Mode | null;
  modeFrom: string;
  /** Why the chat only reads whatever its mode, "" where it does not. */
  reads: string;
  rules: readonly RuleRow[];
  /** Its settings as the desktop's page holds them; null until they were read. */
  settings: any;
};

/** @param ran what its last turn ran on, by the chat's row @param now for what is left of a plan */
export function setupOf(ran: RanOn, doc: Doc | undefined, book: Book, now: number): Setup {
  const settings = viewSettingsOf(doc ?? {});
  const read = settingsRead(settings);
  const eff = (read && settings.effective.model) || {};
  const lane = eff.name ? splitEffortLane(eff.name, (id) => book.models.some((one) => one.id === id), book.families) : null;
  // A chat that another client started may name no model: it keeps the one its last turn ran on.
  const model = shownName(lane?.base || eff.name || ran.model || "");
  const at = model ? locate(book.families, model) : null;
  const family = read && at ? at.family : null;
  const tuning = read && at ? tuningSet(at, eff, lane) : NO_TUNING;
  const name = at ? familyName(at.family) : prettyModel(model) || "Its model";
  const tag = tagOf(eff.meta);
  const card = !tag ? null : book.cards?.find((one) => one.tag === tag) ?? { ...cardOf({ tag, name: book.cards ? `${tag} (not in Library)` : tag, meta: true }), gone: !!book.cards };
  const names = rowNames(book);
  const login = at && book.accounts.find((one) => one.upstream === at.family.upstream);
  const own = MODES.find(({ id }) => id === settings.effective?.loop?.permissions);
  return {
    on: at ? familyOn(at.family, book.accounts) : model === shownName(ran.model ?? "") ? ran : { model },
    model, name, short: chipLabelOf(card, name.replace(/^Claude /, ""), "Its model") + wentOnto(settings.fallbackActive, names),
    card, family, tuning, face: tuningFace(family, tuning),
    from: !eff.effort && lane ? "from the model name" : sourceWords(sourceOfKnob("model.effort", settings)),
    paid: !at ? "" : login ? [names.full({ upstream: login.upstream }), leftWords(login, now)].filter(Boolean).join(" · ") : [book.models.find((one) => one.upstream === at.family.upstream)?.upstreamName, priceLine(at.family)].filter(Boolean).join(" · "),
    mode: own ? (settings.readOnlyPinned ? (READ_ONLY.id as Mode) : own.id) : null,
    modeFrom: sourceWords(sourceOfKnob("loop.permissions", settings)),
    reads: settings.readOnlyPinned && own ? readingWords({ name: card?.name || tag }, own.label) : "",
    rules: settings.rulesInForce, settings: read ? settings : null,
  };
}

/** The chat's own mode, which its card's reading may stand over. */
export const ownMode = ({ settings }: Setup) => settings?.effective?.loop?.permissions as Mode | undefined;

const section = ({ settings, model }: Setup) => ({ ...settings?.effective?.model, name: settings?.effective?.model?.name || model });
/** What changes with a tuning, or with a model picked (`changed` null); null where nothing does. */
export function tunes(setup: Setup, family: Family, want: Tuning, changed: keyof Tuning | null): Change | null {
  const eff = section(setup);
  const { patch } = planWrite(family, want, { changed, eff, thinkingBudget: Number(eff.thinking?.budget) || undefined });
  return patch ? { patch } : null;
}
/** What a row of the Fallback order writes of a chat that runs on it alone: its model, with the chat's own tuning but for what the row names. */
function planned(setup: Setup, book: Book, target: Target) {
  const at = locate(book.families, shownName(target.model));
  if (!at) return { name: target.model };
  const eff = section(setup);
  return planWrite(at.family, rowTuning(at.family, setup.tuning, target), { eff, thinkingBudget: Number(eff.thinking?.budget) || undefined }).patch?.model;
}
/** A chat's place in its machine's Fallback order (`view`, null until read), and what changes it; null where it has none: on another machine's model, or run by an agent of the person's. */
export function choiceOf(setup: Setup, book: Book, view: any, session: string, write: (change: Change) => Promise<unknown>): AccountChoice | null {
  const { settings, family, card } = setup;
  if (!settings || card || family?.onMachine) return null;
  const eff = section(setup);
  const had = eff.fallbackPreset || null;
  const preset = view?.presets?.find((one: any) => one.id === had);
  return {
    session, automatic: settings.orderAgent ?? null, recovery: eff.accountRecovery, onOrder: eff.fallbackOrder === true,
    preset: preset?.id ?? null, ...(preset ? { presetName: preset.name } : {}), upstream: family?.upstream, model: eff.name,
    async save(agent, _resume, _policy, target, to = null) {
      await write(orderPatch({ agent, to, had, model: target && planned(setup, book, target) }));
      return true;
    },
  };
}
/** Another model, which takes the tuning in force as far as it has the same. */
export const picks = (setup: Setup, family: Family) => tunes(setup, family, carried(family, setup.tuning), null);
/** The model's own tuning given back: what the project and the machine set stands. */
export function untunes(setup: Setup): Change | null {
  if (!setup.family) return null;
  const own = new Set(Object.entries(setup.settings?.sources ?? {}).filter(([, whose]) => whose === "session").map(([path]) => path));
  const { patch, unset } = planReset(setup.family, { eff: section(setup), own });
  return patch || unset.length ? { ...(patch ? { patch } : {}), unset } : null;
}
/** Picked for Codex, a model without Fast runs at Standard. */
export const slows = ({ patch }: Change) => {
  const { name, codexSpeed } = (patch as any)?.model ?? {};
  return !!name && codexSpeed === "standard";
};
