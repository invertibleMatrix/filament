// The pictures an answer names. One is asked of its host only once the person wants it: its address could carry anything
// there (the desktop's rule, ui/lib/md.js `imageHtml`).
import { useCallback, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { MarkdownImageBlock, MarkdownImageOccurrence, MarkdownImageSource } from "react-native-enriched-markdown";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { hostOf } from "./places";

/** The addresses the person asked to see, for as long as the app runs. */
const wanted = new Set<string>();
const NOTHING: MarkdownImageSource = { uri: "" };

export function usePictures() {
  const [count, setCount] = useState(wanted.size);
  const held = useRef<{ url: string; draw: (source: MarkdownImageSource) => void }[]>([]);
  /** What the view may load for a picture. Until it is told, it asks nobody. */
  const source = useCallback(({ url }: Pick<MarkdownImageOccurrence, "url">) =>
    wanted.has(url) ? { uri: url } : !hostOf(url) ? NOTHING : new Promise<MarkdownImageSource>((draw) => void held.current.push({ url, draw })), []);
  const show = useCallback(({ url }: { url: string }) => {
    if (!hostOf(url)) return;
    wanted.add(url);
    for (const picture of held.current) if (picture.url === url) picture.draw({ uri: url });
    held.current = held.current.filter((picture) => picture.url !== url);
    setCount(wanted.size);
  }, []);
  // A new count makes these anew, which is how the view asks again what stands in a picture's place.
  const renderers = useMemo(() => ({
    image: ({ url, altText }: Pick<MarkdownImageBlock, "url" | "altText">) =>
      wanted.has(url) ? undefined : <HeldPicture address={url} about={altText} onShow={() => show({ url })} />,
  }), [show, count]);
  return { source, show, renderers };
}

function HeldPicture({ address, about, onShow }: { address: string; about: string; onShow: () => void }) {
  const c = useColors();
  const host = hostOf(address);
  if (!host) return <Words line={24} style={styles.words}>{about}</Words>;
  return (
    <View style={[styles.held, { backgroundColor: c.code, borderColor: c.hair }]}>
      <View style={styles.said}>
        {about ? <Words size={14} numberOfLines={2}>{about}</Words> : null}
        <Words size={12.5} tone="l3" numberOfLines={1}>{`From ${host}`}</Words>
      </View>
      <Button small onPress={onShow}>Show image</Button>
    </View>
  );
}

const styles = StyleSheet.create({
  held: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14, padding: 12, borderWidth: 1, borderRadius: 14 },
  said: { flex: 1, minWidth: 0, gap: 2 },
  words: { marginBottom: 12 },
});
