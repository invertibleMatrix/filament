import type { Choice, Source } from "./types";

/** The choices that have every word asked for, in their own name, what is said of them or who offers them. */
export function findChoices(sources: readonly Source[], asked: string): { source: Source; choices: readonly Choice[] }[] {
  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return sources.flatMap((source) => {
    const choices = source.choices.filter(({ name, detail }) => {
      const all = `${name} ${detail} ${source.name}`.toLowerCase();
      return words.every((word) => all.includes(word));
    });
    return choices.length ? [{ source, choices }] : [];
  });
}
