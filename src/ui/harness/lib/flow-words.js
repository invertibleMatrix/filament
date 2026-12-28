// @ts-check
// The message that asks the main agent to design a workflow, for the page and for the phone's app.

/** The command that asks your main agent for a flow (HarnessV4_OneAgent_Plan OA3, OA-D6). */
export const FLOW_WORD = "/workflow";
/** Shown when either spelling is sent without a request. */
export const FLOW_USAGE = "/workflow needs your words after it: what the workflow is for. Your agent designs it from them";
/**
 * Read /workflow or its /flow alias. An empty request returns "", any other message returns null.
 * @param {string} text
 */
export function flowWordsOf(text) {
  const m = /^\/(?:work)?flow(?:\s+([\s\S]*))?$/i.exec(String(text || "").trim());
  return m ? String(m[1] || "").trim() : null;
}
