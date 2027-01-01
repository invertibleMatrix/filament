// What a keyboard did to what stands in its field, in the letters a person sees.

/** A face of several signs is taken back as one: a skin, a flag's two halves, those joined to one another. */
function letters(text: string): string[] {
  const all: string[] = [];
  let flag = false;
  for (const sign of text) {
    const at = sign.codePointAt(0)!;
    const half = at >= 0x1f1e6 && at <= 0x1f1ff;
    const joins = at === 0x200d || at === 0xfe0f || at === 0xfe0e || at === 0x20e3 || (at >= 0x1f3fb && at <= 0x1f3ff) || (at >= 0xe0020 && at <= 0xe007f);
    if (all.length && (joins || all.at(-1)!.endsWith("\u200d") || (half && flag))) all[all.length - 1] += sign;
    else all.push(sign);
    flag = half && !flag;
  }
  return all;
}

/** From `was` to `is`: how many letters of its end are taken back, and what follows then. */
export function changed(was: string, is: string): { back: number; more: string[] } {
  const before = letters(was);
  const now = letters(is);
  let same = 0;
  while (same < before.length && before[same] === now[same]) same++;
  return { back: before.length - same, more: now.slice(same) };
}
