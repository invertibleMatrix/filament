import { useTalks } from "../chat/talk";
import { makerOf, Tile, type RanOn } from "../look/Mark";

/** The mark of what runs: a model's maker, or the crown of an orchestrator, which runs on several. */
export const OnTile = ({ on, size }: { on: RanOn | null; size: number }) => (on ? <Tile maker={makerOf(on)} size={size} /> : <Tile icon="crown" tone="purple" size={size} />);
export const SetupTile = ({ size }: { size: number }) => <OnTile on={useTalks((now) => now.setup.on)} size={size} />;
