// An answer, drawn from its Markdown by the phone's own text views: words are chosen across its paragraphs, and while it
// is written only what is new in it is laid out. Everything the app says in Markdown goes through here, so the library
// that draws it can be changed in one place.
import { useCallback } from "react";
import { EnrichedMarkdownText } from "react-native-enriched-markdown";
import { soft } from "../look/colors";
import { useColors } from "../look/Look";
import type { Live } from "./live";
import { lookOf } from "./look";
import { usePictures } from "./pictures";
import { type Place, placeOf } from "./places";

/** As the desktop reads Markdown: a line break in it is one. Math is shown as it is written. */
const READ = { latexMath: false, hardSoftBreaks: true };
/** Each word stands as it comes. */
const COMING = { animation: "none" } as const;

export type AnswerProps = { onOpen: (place: Place) => void; testID?: string } & ({ words: string; live?: undefined } | { live: Live; words?: undefined });

export function Answer({ words, live, onOpen, testID }: AnswerProps) {
  const c = useColors();
  const { source, show, renderers } = usePictures();
  const press = useCallback(({ url }: { url: string }) => {
    const place = placeOf(url);
    if (place) onOpen(place);
  }, [onOpen]);
  return (
    <EnrichedMarkdownText
      testID={testID}
      flavor="github"
      {...(live ? { stream: live.stream } : { markdown: words })}
      markdownStyle={lookOf(c)}
      md4cFlags={READ}
      streamingConfig={COMING}
      resolveImageSource={source}
      renderers={renderers}
      onImagePress={show}
      onLinkPress={press}
      enableLinkPreview={false}
      enableTaskListItemToggle={false}
      selectionColor={soft(c.blue, 0.35)}
      selectionHandleColor={c.blue}
    />
  );
}
