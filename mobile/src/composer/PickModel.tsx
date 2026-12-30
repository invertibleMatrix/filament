// A model chosen for one thing alone, a summary or a sub-agent: which it is, and the picker that a press on it opens.
// Nothing of it is written to the chat's settings.
import { useMemo } from "react";
import { View } from "react-native";
import { familyName, locate, prettyModel } from "../../../src/ui/harness/lib/families.js";
import { familyOn, pickerOf } from "../../../src/ui/harness/lib/model-picks.js";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { makerOf, Tile } from "../look/Mark";
import { Item, Note, Well } from "../parts/Group";
import { Sheet, useSheet } from "../parts/Sheet";
import { Picker } from "./Picker";
import type { Book, Family } from "./setup";

type Of = { /** What the model is here: "Side model". */ title: string; sub: string; book: Book; /** What may be chosen, where that is not every model. */ families?: Family[]; /** Its name, "" for none yet. */ model: string; onPick: (model: string) => void };

/** @param words what it is chosen for @param onOpen where the picker takes another place than a sheet of its own */
export function PickModel({ words, onOpen, ...of }: Of & { words: string; onOpen?: () => void }) {
  const { open } = useSheet();
  const { book, families = book.families, model, title } = of;
  const family = model ? locate(families, model)?.family : null;
  const name = family ? familyName(family) : model ? prettyModel(model) : "Choose a model";
  return (
    <View style={{ marginTop: 9 }}>
      <Well>
        <Item
          lead={family ? <Tile maker={makerOf(familyOn(family, book.accounts))} size={30} /> : <Model />} title={name} sub={words} label={`Change the ${title.toLowerCase()}, ${name}`} goes
          onPress={onOpen ?? (() => open(<PickSheet {...of} />))}
        />
      </Well>
    </View>
  );
}
function Model() {
  const c = useColors();
  return <Icon name="bot" size={20} color={c.l2} />;
}

const PickSheet = ({ title, sub, ...of }: Of) => <Sheet tall title={title} sub={sub}><PickOne {...of} /></Sheet>;
export function PickOne({ book, families = book.families, model, onPick, onDone }: Pick<Of, "book" | "families" | "model" | "onPick"> & { onDone?: () => void }) {
  const picks = useMemo(() => pickerOf({ models: book.models, families, accounts: book.accounts, machines: families === book.families ? book.machines : [] }), [book, families]);
  const family = (model && locate(families, model)?.family) || null;
  return <Picker picks={picks} book={book} family={family} missing={family ? "" : model} hint="Models, or fast, 1M…" reads={<Note>Asking its computer…</Note>} onModel={(of) => onPick(of.members[0]!.id)} onDone={onDone} />;
}
