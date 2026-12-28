// An answer while it is written. Its text stands outside React: a word that comes draws the answer again, nothing else.
import { createMarkdownStream, type MarkdownStream } from "react-native-enriched-markdown";

export type Live = {
  stream: MarkdownStream;
  /** All that is written so far. What only goes on is added to it; any other text takes its place. */
  say: (words: string) => void;
  end: () => void;
};

export function liveAnswer(words = ""): Live {
  const stream = createMarkdownStream(words);
  let said = words;
  return {
    stream,
    say: (next) => {
      if (next === said) return;
      if (next.startsWith(said)) stream.append(next.slice(said.length));
      else stream.reset(next);
      said = next;
    },
    end: () => stream.end(),
  };
}
