// The phone's own copies of what is attached to a message, in the folder its backups leave out, and what it draws of a picture.
import { Directory, File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { folder } from "../../modules/filament-transport";
import { newPiece, TEXT_MOST, type Pieces } from "./attach";

const FORMATS: Readonly<Record<string, SaveFormat>> = { "image/jpeg": SaveFormat.JPEG, "image/png": SaveFormat.PNG, "image/webp": SaveFormat.WEBP };
/** As the desktop's canvas writes one. */
const QUALITY = 0.9;
const here = () => {
  if (!folder) throw new Error("There is no place for a file here");
  const at = new Directory(`file://${encodeURI(folder)}`, "attached");
  if (!at.exists) at.create({ intermediates: true });
  return at;
};

export const pieces: Pieces = {
  async draw(uri, type, to) {
    const asked = ImageManipulator.manipulate(uri);
    const image = await (to ? asked.resize(to) : asked).renderAsync();
    const format = FORMATS[type] ?? SaveFormat.JPEG;
    const saved = await image.saveAsync({ format, compress: QUALITY });
    return { uri: saved.uri, type: FORMATS[type] ? type : "image/jpeg", size: new File(saved.uri).size, width: saved.width, height: saved.height };
  },
  async text(uri) {
    const file = new File(uri);
    const read = file.open();
    try {
      // No letter takes more than four bytes.
      return new TextDecoder().decode(await read.readBytes(Math.min(file.size, 4 * TEXT_MOST)));
    } finally {
      read.close();
    }
  },
  async keep(from, ending) {
    const to = new File(here(), `${newPiece()}.${ending}`);
    if ("uri" in from) await new File(from.uri).copy(to);
    else await to.write(from.text);
    return to.name;
  },
  at(file) {
    const one = folder ? new File(here(), file) : null;
    return one?.exists ? one.uri : null;
  },
  only(files) {
    if (!folder) return;
    for (const one of here().list()) if (one instanceof File && !files.includes(one.name)) one.delete();
  },
};
