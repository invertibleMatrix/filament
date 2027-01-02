// What stands under a finished answer: what it made and changed, why it failed, and its foot with the details behind it.
import { memo } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { replyTextOf } from "../../../src/ui/harness/lib/labels.js";
import { detailRows, type footSaid } from "../../../src/ui/harness/lib/turn-foot.js";
import { useLists } from "../chats/desk";
import { soft } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { Item, Label, Note, Well } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useStore } from "../store/store";
import { GoOn, limitNow } from "./GoOn";
import { useHere } from "./here";
import { Card, Chevron, Code, Link } from "./parts";
import type { RowOf } from "./rows";

type Said = ReturnType<typeof footSaid>;

export const Foot = memo(function Foot({ row: { said, turn } }: { row: RowOf<"foot"> }) {
  const { agent, copy, fork, viewOnly } = useHere();
  const { open } = useSheet();
  const { details } = said;
  const does: Partial<Record<Said["acts"][number]["key"], () => void>> = {
    copy: () => copy(replyTextOf(turn.blocks)),
    ...(agent ? {} : { fork: () => fork(turn) }),
    ...(details && !agent ? { details: () => open(<Details details={details} />) } : {}),
  };
  return (
    <View>
      {said.status.filter((flag) => !flag.press && !(flag.words === "failed" && turn.error)).map((flag) => <Words key={flag.words} size={13} line={19} tone={flag.tone === "err" ? "err" : flag.tone === "warn" || flag.tone === "ask" ? "needs" : "l3"} style={styles.flag}>{flag.words}</Words>)}
      <View style={styles.foot}>
        {said.acts.map(({ key, title, icon, writes, disabled }) => {
          const press = does[key];
          return press && !(writes && viewOnly) ? <Small key={key} icon={icon as IconName} label={title} disabled={disabled} onPress={press} /> : null;
        })}
        <Words size={12.5} tone="l3" numberOfLines={1} style={[digits, styles.meta]}>{[said.when, ...said.meta.map((fact) => fact.text)].filter(Boolean).join(" · ")}</Words>
      </View>
    </View>
  );
});
function Small({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled?: boolean; onPress: () => void }) {
  const c = useColors();
  return <Press sinks label={label} disabled={disabled} onPress={onPress} style={styles.small}><Icon name={icon} size={16} color={c.l3} /></Press>;
}

/** The desktop says these beside something else: here each stands by itself. */
const sentence = (words: string) => words.slice(0, 1).toUpperCase() + words.slice(1);

/** The turn's numbers, and what Filament did to it. */
function Details({ details }: { details: NonNullable<Said["details"]> }) {
  const rows = detailRows(details);
  return (
    <Sheet title="This turn">
      <SheetScroll>
        <Well>{rows.map(({ label, value, title }) => <Item key={label} title={label} value={value} sub={title === value ? undefined : sentence(title)} />)}</Well>
        {details.changes.length ? (
          <>
            <Label end={details.more ? `+${details.more} more` : undefined}>What Filament did</Label>
            {details.changes.map((words, i) => <Note key={i}>{words}</Note>)}
          </>
        ) : null}
      </SheetScroll>
    </Sheet>
  );
}

const LETTERS: Record<string, "green" | "red" | "orange" | "blue"> = { A: "green", D: "red", M: "orange" };
export const FilesCard = memo(function FilesCard({ row: { said, open, key } }: { row: RowOf<"files"> }) {
  const c = useColors();
  const { agent, chat, viewOnly } = useHere();
  const { acts } = useLists();
  const { head, added, removed, rows, more, during, note } = said;
  return (
    <Card>
      <Press state={{ expanded: open }} onPress={() => chat.turn(key)} style={styles.head}>
        <Icon name="fileDiff" size={17} color={c.l2} />
        <Words size={14.5} weight={600} style={styles.fill} numberOfLines={2}>{head}</Words>
        {said.count && added ? <Words size={13} weight={600} color={c.green} style={digits}>{added}</Words> : null}
        {said.count && removed ? <Words size={13} weight={600} color={c.red} style={digits}>{removed}</Words> : null}
        <Chevron open={open} />
      </Press>
      {open ? (
        <>
          {rows.map((file) => (
            <View key={`${file.place} ${file.title}`} style={styles.file} accessible accessibilityLabel={file.label}>
              {file.letter ? <View style={[styles.letter, { backgroundColor: soft(c[LETTERS[file.letter] ?? "blue"], 0.16) }]}><Words size={11} weight={700} color={c[LETTERS[file.letter] ?? "blue"]}>{file.letter}</Words></View> : null}
              <View style={styles.fill}>
                <Words size={14} numberOfLines={1} ellipsizeMode="middle">{file.path}</Words>
                {file.place || file.also || file.via ? <Words size={12.5} tone="l3" numberOfLines={1}>{[file.place, file.also, file.via].filter(Boolean).join(" · ")}</Words> : null}
              </View>
              <Words size={12.5} tone="l3" style={digits}>{file.binary ? "binary" : [file.added, file.removed].filter(Boolean).join(" ")}</Words>
            </View>
          ))}
          {more ? <Words size={13} tone="l3">{more}</Words> : null}
          {during ? <Words size={13} line={19} tone="l3">{[during.words, during.names.join("\n"), during.more].filter(Boolean).join("\n")}</Words> : null}
          {note ? <Words size={12.5} line={18} tone="l3">{sentence(note)}</Words> : null}
          {agent || viewOnly ? null : <Link onPress={() => acts.changes(chat.place)}>Open Changes</Link>}
        </>
      ) : null}
    </Card>
  );
});

export const Fault = memo(function Fault({ row: { said, limit, again, open, key, turn } }: { row: RowOf<"fault"> }) {
  const c = useColors();
  const { agent, chat, viewOnly } = useHere();
  const last = useStore(chat.now, ({ turns }) => turns.at(-1)?.n === turn.n);
  // Its plan's own words lead: what its agent said of it stands under them.
  const plan = limit && limitNow(limit, Date.now());
  const under = plan ? [said.head, said.more, said.detail].filter(Boolean).join("\n\n") : said.detail;
  return (
    <View style={[styles.fault, { backgroundColor: soft(c.red, 0.1), borderColor: soft(c.red, 0.35) }]}>
      <View style={styles.top}>
        <Tile icon="warning" tone="red" size={28} />
        <View style={styles.fill}>
          <Words says={last} size={15} weight={600} line={21}>{plan?.title ?? said.head}</Words>
          {(plan ? plan.line : said.more) ? <Words size={13.5} line={19.5} tone="l2">{plan ? plan.line : said.more}</Words> : null}
          {said.repeat ? <Words size={13.5} line={19.5} tone="needs">{said.repeat}</Words> : null}
        </View>
      </View>
      {last && (again || limit) && !viewOnly && !agent ? <GoOn turn={turn} limit={limit} again={again} /> : null}
      {under ? (open ? <Code id={key} text={under} tone="l2" /> : null) : null}
      {under ? <Link onPress={() => chat.turn(key)}>{open ? "Hide what was said" : "What was said under it"}</Link> : null}
    </View>
  );
});

/** What it drew or published, by its name. */
export const Piece = memo(function Piece({ row: { piece, turn } }: { row: RowOf<"piece"> }) {
  const c = useColors();
  const { agent, chat } = useHere();
  const { acts } = useLists();
  const title = piece.title.replaceAll("_", " ") || (piece.what === "page" ? "A page" : "A drawing");
  // An agent's turns are numbered by themselves, and not as the chat's that its work was for.
  const made = { place: chat.place, turn: agent ? null : turn.n, piece: piece.id };
  const show = piece.what === "drawing" ? () => acts.drawing(made, piece.title) : piece.name ? () => acts.artifact(chat.place.machine, piece.name, made) : undefined;
  return (
    <Press label={`Open ${title}`} disabled={!show} onPress={show} style={[styles.piece, { backgroundColor: c.card, borderColor: c.hair }]}>
      <View style={styles.top}>
        <Tile icon={piece.what === "page" ? "appWindow" : "shapes"} tone={piece.what === "page" ? "blue" : "purple"} size={34} />
        <View style={styles.fill}>
          <Words size={15} weight={600} numberOfLines={2}>{title}</Words>
          <Words size={13} tone="l2">{piece.what === "page" ? "Page" : "Drawing"}</Words>
        </View>
        {show ? <Icon name="chevronRight" size={16} color={c.l3} /> : null}
      </View>
    </Press>
  );
});

export const Sites = memo(function Sites({ row: { sites } }: { row: RowOf<"sites"> }) {
  const c = useColors();
  return (
    <View style={styles.sites}>
      {sites.map(({ url, title }) => (
        <Press key={url} label={`Open ${title}`} onPress={() => void Linking.openURL(url).catch(() => {})} style={[styles.site, { borderColor: c.hair, backgroundColor: c.card }]}>
          <Icon name="globe" size={16} color={c.blue} />
          <View style={styles.fill}>
            <Words size={14} weight={600} numberOfLines={1}>{title}</Words>
            <Words size={12.5} tone="l3" numberOfLines={1}>{url.replace(/^https?:\/\//, "")}</Words>
          </View>
          <Icon name="externalLink" size={14} color={c.l3} />
        </Press>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  foot: { flexDirection: "row", alignItems: "center", gap: 2, marginLeft: -9 },
  small: { width: 34, height: 36, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  meta: { flex: 1, minWidth: 0, marginLeft: 4 },
  flag: { paddingTop: 2 },
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 30, borderRadius: 8 },
  file: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 28 },
  letter: { width: 20, height: 20, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  fault: { borderWidth: 1, borderRadius: 18, padding: 13, gap: 8 },
  top: { flexDirection: "row", gap: 11, alignItems: "center" },
  piece: { borderWidth: 1, borderRadius: 16, paddingVertical: 11, paddingHorizontal: 13 },
  sites: { gap: 8 },
  site: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 50, paddingVertical: 7, paddingHorizontal: 13, borderWidth: 1, borderRadius: 16 },
});
