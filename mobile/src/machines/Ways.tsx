import type { Machine } from "../../modules/filament-transport";
import { Tile } from "../look/Mark";
import { Item, Label, Well } from "../parts/Group";
import { fromAnywhere, hostOf, onTailnet } from "./link";
import { useStanding } from "./mine";
import { placeOf } from "./words";

const lookOf = (origin: string) => (fromAnywhere(origin) ? ["globe", "indigo"] as const : onTailnet(origin) ? ["globe", "green"] as const : ["wifi", "blue"] as const);
/** A home's address from outside is no one's to read over a shoulder. */
const subOf = (origin: string) => (/^line:\/\/[\d.]+:/.test(origin) ? "Through your home's router" : hostOf(origin));

/** Where a machine is reached. The way in use wears the check. */
export function Ways({ machine }: { machine: Machine }) {
  const { way } = useStanding(machine);
  return (
    <>
      <Label>It is reached</Label>
      <Well>
        {machine.origins.map((origin) => {
          const [icon, tone] = lookOf(origin);
          return <Item key={origin} lead={<Tile icon={icon} tone={tone} size={30} />} title={placeOf(origin)} sub={subOf(origin)} picked={origin === way || undefined} />;
        })}
      </Well>
    </>
  );
}
