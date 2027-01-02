// A file of the phone's handed to where the person wants it: on an iPhone its own sheet saves it, sends it or opens it.
// Android's sends it alone, so there it is put in the person's Downloads first.
import { Directory, File, Paths } from "expo-file-system";
import { Share } from "react-native";
import { hands } from "../../../modules/filament-transport";

/** The folders handed over from since the app started: what one of an earlier run left goes with the first. */
let handed = 0;
/** Under the name it is to have there. It goes again once the sheet does: what was taken of it is a copy. `say`: the app's own line, for where the phone says nothing itself. */
export async function share(what: { uri: string; name?: string } | { text: string; name: string }, say: (words: string, then?: () => void, label?: string) => void) {
  const all = new Directory(Paths.cache, "shared");
  if (!handed && all.exists) all.delete();
  const folder = new Directory(all, String(++handed));
  folder.create({ intermediates: true });
  const from = "uri" in what ? new File(what.uri) : null;
  const to = new File(folder, what.name ?? from!.name);
  if (from) await from.move(to);
  else to.write((what as { text: string }).text);
  if (hands) {
    const kept = await hands.keepFile(to.uri);
    const send = () => hands!.sendFile(kept ?? to.contentUri, to.name);
    if (!kept) return send();
    folder.delete();
    return say("Saved to your Downloads", () => void send().catch(() => say("It could not be handed over")), "Share");
  }
  await Share.share({ url: to.uri }).finally(() => folder.delete());
}
