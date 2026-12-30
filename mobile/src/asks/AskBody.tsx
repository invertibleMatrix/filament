// What an ask says and the ways to answer it, the same on its card in the Inbox and in its chat.
import type { ReactNode } from "react";
import { useLists } from "../chats/desk";
import { Link } from "../chat/parts";
import { Button } from "../parts/Button";
import { useSheet } from "../parts/Sheet";
import type { Ask } from "./ask";
import { Buttons, Small, type Does } from "./parts";
import { Says, Speech } from "./Says";
import { useWhole } from "./whole";
import { Ways } from "./Ways";
import { WholeSheet } from "./WholeSheet";

export type BodyProps = {
  /** What the card's head says already. */
  said: readonly string[];
  /** What stands under the ask's own words: the machine it runs on. */
  where?: ReactNode;
  /** The phone may only look at its machine. */
  viewOnly: boolean;
  does: Does;
  /** Opens its chat, where that is not before the person. */
  onOpen?: () => void;
};
/** In its own chat, what its feed left out is read: how that stands, and what reads it again. */
export type Rest = { failed: boolean; again: () => void };
export const LOOKS_ONLY = "This phone may only look there. Answer it on that computer.";
const READS: Partial<Record<Ask["kind"], string>> = { plan: "Read the plan", question: "Read all of it", link: "See the whole address" };

export function AskBody({ ask, rest, said, where, viewOnly, does, onOpen }: BodyProps & { ask: Ask; rest?: Rest }) {
  const { acts } = useLists();
  const { open } = useSheet();
  const { cut, read } = useWhole(ask);
  const why = ask.stuck || (viewOnly ? LOOKS_ONLY : !ask.part ? "" : !rest ? "There is more to it than a list holds. Read it and answer it in its chat." : rest.failed ? "The rest of it could not be read." : "Reading the rest of it…");
  const whole = () => open(<WholeSheet ask={ask} why={why} />);
  const label = READS[ask.kind] ?? "See all of it";
  const unread = cut && !read && !why;
  /** Its questions stand with their answers. */
  const asks = ask.kind === "question" && !why && !unread;
  return (
    <>
      <Says ask={ask} said={said} cut={cut} />
      {asks ? null : ask.kind === "question" ? ask.questions.map((q) => <Speech key={q.id} words={said.includes(q.says) ? "" : q.says} cut={cut} />) : null}
      {asks ? null : where}
      {cut && !unread ? <Link onPress={whole}>{label}</Link> : null}
      {why ? <Small>{why}</Small> : null}
      {why ? (onOpen || rest?.failed ? <Buttons><Button grow onPress={onOpen ?? rest!.again}>{onOpen ? "Open the chat" : "Try again"}</Button></Buttons> : null)
        : unread ? (
          <Buttons>
            {ask.kind === "permission" ? <Button onPress={() => does(() => acts.answer(ask, { choice: "deny" }))}>Deny</Button> : null}
            <Button main grow onPress={whole}>{label}</Button>
          </Buttons>
        ) : <Ways ask={ask} said={said} where={where} does={does} onOpen={onOpen} />}
    </>
  );
}
