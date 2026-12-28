import { useTalk, useTalks } from "../chat/talk";
import { Tile } from "../look/Mark";
import { pickTap } from "../parts/feel";
import { Item, Well } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { MODES } from "./types";

/** What the agent may do without asking. */
export function ModeSheet() {
  const { acts } = useTalk();
  const { close } = useSheet();
  const mode = useTalks((now) => now.setup.mode);
  return (
    <Sheet title="What the agent may do">
      <SheetScroll>
        <Well>
          {MODES.map(({ id, label, icon, tone, about }) => (
            <Item key={id} lead={<Tile icon={icon} tone={tone} size={30} />} title={label} sub={about} picked={id === mode}
              onPress={() => { pickTap(); acts.tune({ mode: id }); close("seen"); }} />
          ))}
        </Well>
      </SheetScroll>
    </Sheet>
  );
}
