import { useTalks } from "../chat/talk";
import { makerOf, Tile } from "../look/Mark";
import type { Card } from "./setup";

export const CardTile = ({ card: { icon, tone }, size }: { card: Card; size: number }) => <Tile icon={icon} tone={tone} size={size} />;
/** The mark of whoever made the model the chat runs on. */
export const SetupTile = ({ size }: { size: number }) => <Tile maker={makerOf(useTalks((now) => now.setup.on))} size={size} />;
