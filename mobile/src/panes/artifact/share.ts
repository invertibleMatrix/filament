// A file of the phone's handed to where the person wants it: the phone's own sheet saves it, sends it or opens it.
import { Directory, File, Paths } from "expo-file-system";
import { Share } from "react-native";

/** The folders handed over from since the app started: what one of an earlier run left goes with the first. */
let handed = 0;
/** Under the name it is to have there. It goes again once the sheet does: what was taken of it is a copy. */
export async function share(what: { uri: string; name?: string } | { text: string; name: string }) {
  const all = new Directory(Paths.cache, "shared");
  if (!handed && all.exists) all.delete();
  const folder = new Directory(all, String(++handed));
  folder.create({ intermediates: true });
  const from = "uri" in what ? new File(what.uri) : null;
  const to = new File(folder, what.name ?? from!.name);
  if (from) await from.move(to);
  else to.write((what as { text: string }).text);
  await Share.share({ url: to.uri }).finally(() => folder.delete());
}
