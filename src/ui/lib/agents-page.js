// @ts-check
// The Library's page of the person's agents, as every page names it: its orchestrators and its worker agents (the
// plan's p8, Teams became orchestrators). The server's words are core/folded-cards.js `AGENTS_PAGE`; a page imports
// nothing of src/core, so it keeps its own copy.

/** The page's name, as the left bar and the Library list it. */
export const AGENTS_LABEL = "Agents";
/** That page in a sentence, as a tooltip or a line sends the person there. */
export const AGENTS_PAGE = `Library › ${AGENTS_LABEL}`;
