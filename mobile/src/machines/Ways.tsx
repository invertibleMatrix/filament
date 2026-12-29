import type { Machine } from "../../modules/filament-transport";
import { Tile } from "../look/Mark";
import { Item, Label, Well } from "../parts/Group";
import { hostOf, onTailnet } from "./link";
import { useStanding } from "./mine";
import { placeOf } from "./words";

/** Where a machine is reached. The way in use wears the check. */
export function Ways({ machine }: { machine: Machine }) {
  const { way } = useStanding(machine);
  return (
    <>
      <Label>It is reached</Label>
      <Well>
        {machine.origins.map((origin) => (
          <Item key={origin} lead={<Tile icon={onTailnet(origin) ? "globe" : "wifi"} tone={onTailnet(origin) ? "green" : "blue"} size={30} />} title={placeOf(origin)} sub={hostOf(origin)} picked={origin === way || undefined} />
        ))}
      </Well>
    </>
  );
}
