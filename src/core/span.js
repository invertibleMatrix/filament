// @ts-check
// A span of time as a person types it — "since tuesday 14:30", "last 5 hours", "dec 20 to dec 22" — for `filament usage`
// and `GET /usage/breakdown?range=…`. Pure: it is told what "now" is (`2026-12-26T15:42`), on the clock the usage is
// counted by. A moment here is a word, `2026-12-26` for a day or `2026-12-26T14:30` for a minute of one. The page has a
// copy (ui/harness/lib/span.js), as a page never imports core: the two are pinned equal by test/usage-span-words.test.js.

/** @typedef {{ from: string, to: string | null }} Span  `to`: null runs on to now */

const MINUTE = 60_000;
const DAY = 86_400_000;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const UNITS = Object.freeze({ m: MINUTE, h: 60 * MINUTE, d: DAY, w: 7 * DAY });

// The wall clock counted as if it were UTC: a day here is always 24 hours, whatever the zone does with its own.
/** @param {string} word */
const wallOf = (word) => Date.parse(`${word.slice(0, 10)}T${word.slice(11) || "00:00"}:00Z`);
/** @param {number} wall */
const minuteWord = (wall) => new Date(wall).toISOString().slice(0, 16);
/** @param {number} wall */
const dayWord = (wall) => minuteWord(wall).slice(0, 10);
/** A moment some time on, by the clock on the wall. @param {string} word @param {number} ms */
export const later = (word, ms) => minuteWord(wallOf(word) + ms);
/**
 * The moment `ms` before now as time passes, not as the clock shows it: the two differ by the hour a zone puts its
 * clock on or back by. Without the zone, by the clock. @param {string} now @param {number} ms @param {string} zone
 */
function timeAgo(now, ms, zone) {
  if (!zone) return later(now, -ms);
  // When the clock there says `now`: found from where it stands against UTC, looked at again where that has changed.
  let at = wallOf(now);
  for (let i = 0; i < 2; i++) at += wallOf(now) - wallOf(momentIn(at, zone));
  return momentIn(at - ms, zone);
}
/** A day by its numbers, or null where the calendar has none. @param {number} y @param {number} m  1 to 12 @param {number} d */
function dayFrom(y, m, d) {
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? dayWord(at.getTime()) : null;
}

const WEEKDAY = "(sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)(?:day|nesday|sday|rsday|urday)?";
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";

const YEAR = "((?:19|20)\\d{2})";
/** How far past a span's first day a day without its year may be, to be the next year's: "nov 1 to jan 5". */
const NEXT_YEAR_MS = 183 * DAY;

/**
 * One moment: a day, a time, or both, in any order. `day` is null where only a time was said.
 * @param {string} text @param {string} now @param {string} zone @param {string | null} [from]  the span's first day,
 *   where this is its end
 * @returns {{ day: string | null, time: string | null } | { error: string }}
 */
function readMoment(text, now, zone, from = null) {
  let left = ` ${text} `;
  /** @param {RegExp} re */
  const take = (re) => {
    const m = re.exec(left);
    if (m) left = `${left.slice(0, m.index)} ${left.slice(m.index + m[0].length)}`;
    return m;
  };
  const today = now.slice(0, 10);
  if (take(/\bnow\b/)) return left.trim() ? { error: strange(left) } : { day: today, time: now.slice(11) };
  const ago = take(/\b(\d+|an?)\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|weeks?)\s+ago\b/);
  if (ago) {
    const unit = /** @type {keyof typeof UNITS} */ (ago[2][0]);
    const ms = (Number(ago[1]) || 1) * UNITS[unit];
    if (unit === "m" || unit === "h") {
      const at = timeAgo(now, ms, zone);
      return left.trim() ? { error: strange(left) } : { day: at.slice(0, 10), time: at.slice(11) };
    }
    left += ` ${later(now, -ms).slice(0, 10)} `;
  }
  /** @type {string | null} */
  let day = null;
  /** @type {string | null} */
  let time = null;
  /** @type {RegExpExecArray | null} */
  let m;
  if ((m = take(/\b(\d{4})-(\d{1,2})-(\d{1,2})(?:t(?=\d))?/))) {
    day = dayFrom(Number(m[1]), Number(m[2]), Number(m[3]));
    if (!day) return { error: `There is no ${m[0].trim()} in the calendar.` };
  }
  if ((m = take(/\b(\d{1,2}):(\d{2})\s*([ap]m)?\b/)) || (m = take(/\b(\d{1,2})()\s*([ap]m)\b/))) {
    const h = Number(m[1]);
    if (m[3] ? h < 1 || h > 12 : h > 23) return { error: `${m[0].trim()} is no time of day.` };
    const hour = m[3] ? (h % 12) + (m[3] === "pm" ? 12 : 0) : h;
    if (Number(m[2]) > 59) return { error: `${m[0].trim()} is no time of day.` };
    time = `${String(hour).padStart(2, "0")}:${m[2] || "00"}`;
  } else if (take(/\bnoon\b/)) time = "12:00";
  else if (take(/\bmidnight\b/)) time = "00:00";
  if (!day) {
    if (take(/\btoday\b/)) day = today;
    else if (take(/\byesterday\b/)) day = dayWord(wallOf(today) - DAY);
    else if ((m = take(new RegExp(`\\b(last\\s+)?${WEEKDAY}\\b`)))) {
      const want = WEEKDAYS.indexOf(m[2].slice(0, 3));
      if (from) {
        const first = wallOf(from);
        day = dayWord(first + ((want - new Date(first).getUTCDay() + 7) % 7) * DAY);
      } else {
        const back = (new Date(wallOf(today)).getUTCDay() - want + 7) % 7;
        day = dayWord(wallOf(today) - (back || (m[1] || (time && time > now.slice(11)) ? 7 : 0)) * DAY);
      }
    } else {
      const named = take(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s+${YEAR}\\b)?`));
      const turned = named ? null : take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?=\\s|$)(?:\\s+${YEAR}\\b)?`));
      if (named || turned) {
        const [mo, d, y] = named ? [named[1], named[2], named[3]] : /** @type {RegExpExecArray} */ (turned).slice(1).reduce((/** @type {string[]} */ out, v, i) => ((out[[1, 0, 2][i]] = v), out), []);
        const month = MONTHS.indexOf(mo.slice(0, 3)) + 1;
        const year = Number(y) || Number((from || today).slice(0, 4));
        day = dayFrom(year, month, Number(d));
        // A day without its year is the newest that has been; one that ends a span, the first after its beginning.
        if (day && !y && !from && day > today) day = dayFrom(year - 1, month, Number(d));
        else if (day && !y && from && day < from) {
          const next = dayFrom(year + 1, month, Number(d));
          if (next && (next <= today || wallOf(next) - wallOf(from) < NEXT_YEAR_MS)) day = next;
        }
        if (!day) return { error: `There is no ${d} ${mo[0].toUpperCase()}${mo.slice(1, 3)} in the calendar.` };
      }
    }
  }
  if ((m = /\b\d{1,2}[/.]\d{1,2}\b/.exec(left))) return { error: `${m[0]} could be two days. Write it as ${today}, or with the month's name.` };
  left = left.replace(/\b(at|on|the)\b/g, " ");
  if (left.trim()) return { error: strange(left) };
  if (!day && !time) return { error: "Say a day or a time." };
  return { day, time };
}
/** @param {string} left */
const strange = (left) => `“${left.trim().replace(/\s+/g, " ")}” is no day or time I can read.`;

/** The Monday of a day's week. @param {string} day */
const mondayOf = (day) => dayWord(wallOf(day) - ((new Date(wallOf(day)).getUTCDay() + 6) % 7) * DAY);

/**
 * What a person typed, as a span up to `now`: one moment runs on to now where it says "since" or names a time, and is
 * its whole day where it names a day alone.
 * @param {string} typed @param {string} now  the server's clock, 2026-12-26T15:42
 * @param {string} [zone]  its time zone: an hour is an hour then, also on the night the clock is put on or back
 * @returns {Span | { error: string }}
 */
export function readSpan(typed, now, zone = "") {
  const today = now.slice(0, 10);
  let text = String(typed || "").toLowerCase().replace(/[,]/g, " ").replace(/\b([ap])\.\s?m\.?/g, "$1m").replace(/\s*[–—→]\s*|\s+-\s+/g, " to ").replace(/\s+/g, " ").trim();
  if (!text) return { error: "" };
  const rolling = /^(?:since |in |over |for )?(?:the )?(?:last |past )?(\d+)\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|weeks?)$/.exec(text) || /^(?:in |over |for )?(?:the )?(?:last|past) ()(minute|hour|day)$/.exec(text) || /^(?:in |over |for )?(?:the )?past ()(week)$/.exec(text);
  if (rolling) {
    const n = rolling[1] ? Number(rolling[1]) : 1;
    if (!n) return { error: "Nothing began less than a minute ago." };
    const unit = /** @type {keyof typeof UNITS} */ (rolling[2][0]);
    const ms = n * UNITS[unit];
    return checked({ from: unit === "m" || unit === "h" ? timeAgo(now, ms, zone) : later(now, -ms), to: null }, now);
  }
  const period = /^(?:since )?(this|last) (week|month)$/.exec(text);
  if (period) {
    const [, which, what] = period;
    if (what === "week") return which === "this" ? { from: mondayOf(today), to: null } : { from: dayWord(wallOf(mondayOf(today)) - 7 * DAY), to: dayWord(wallOf(mondayOf(today)) - DAY) };
    const first = `${today.slice(0, 7)}-01`;
    const before = dayWord(wallOf(first) - DAY);
    return which === "this" ? { from: first, to: null } : { from: `${before.slice(0, 7)}-01`, to: before };
  }
  const since = /^(since|from|after|starting|between) /.exec(text);
  if (since) text = text.slice(since[0].length);
  const [a, b, ...more] = text.split(since?.[1] === "between" ? / (?:and|to) / : / (?:to|until|till) /);
  if (more.length) return { error: "Say one beginning and one end." };
  const first = readMoment(a, now, zone);
  if ("error" in first) return first;
  // "14:00 to 16:00 tuesday": the day said at the end is the beginning's too, or the one before for a span over midnight.
  if (!first.day && b != null && b.trim() !== "now") {
    const said = readMoment(b, now, zone);
    if (!("error" in said) && said.day) first.day = said.time && first.time && said.time <= first.time ? dayWord(wallOf(said.day) - DAY) : said.day;
  }
  // A time alone is its last coming: today's, or yesterday's where today's is still to come.
  const day = first.day || (/** @type {string} */ (first.time) <= now.slice(11) ? today : dayWord(wallOf(today) - DAY));
  const from = first.time ? `${day}T${first.time}` : day;
  if (b == null) return checked({ from, to: since || first.time || day === today ? null : day }, now);
  if (b.trim() === "now") return checked({ from, to: null }, now);
  const last = readMoment(b, now, zone, day);
  if ("error" in last) return last;
  const end = last.day || (first.time && last.time && last.time <= first.time ? dayWord(wallOf(day) + DAY) : day);
  return checked({ from, to: last.time ? `${end}T${last.time}` : end }, now);
}

/** A span that can hold something: it began before now, and ends after it began. @param {Span} span @param {string} now @returns {Span | { error: string }} */
export function checked(span, now) {
  if (wallOf(span.from) >= wallOf(now)) return { error: "That is still to come." };
  if (span.to && wallOf(span.to) + (span.to.length > 10 ? 0 : DAY) <= wallOf(span.from)) return { error: "It ends before it begins." };
  return span;
}

/** A moment as a date and time field holds it. @param {string | null} word @param {boolean} [end]  a day that ends a span: the first minute after it */
export const fieldOf = (word, end = false) => (!word ? "" : word.length > 10 ? word : minuteWord(wallOf(word) + (end ? DAY : 0)));

/** What a date and time field holds as a moment: midnight is the day itself. @param {string} value @param {boolean} [end] */
export const wordOfField = (value, end = false) => {
  const v = value.slice(0, 16);
  return !v.endsWith("T00:00") ? v : dayWord(wallOf(v) - (end ? DAY : 0));
};

/** An instant by the clock of a time zone, as a moment. @param {number} ms @param {string} zone */
export function momentIn(ms, zone) {
  /** @type {Record<string, string>} */
  const p = {};
  for (const { type, value } of new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms))) p[type] = value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** A zone's name as it is said beside a time: "Asia/Karachi" as "Karachi time". @param {string} zone */
export const zoneWords = (zone) => (/\//.test(zone) ? `${zone.split("/").pop()?.replace(/_/g, " ")} time` : zone || "");
