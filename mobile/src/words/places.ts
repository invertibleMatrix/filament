// Where a link in an answer leads, by the desktop's rule (lib/md-stream.js): a chat tagged in it, or a page of the web.
// Any other address is its words alone, and a press on it does nothing.
export type Place = { chat: string } | { web: string };

/** The addresses that lead nowhere, as the answer's look names them. */
export const NOWHERE = "^(?!https?://|chat:[A-Za-z0-9_-]{1,64}$)";
export const CHAT = "^chat:";

export function placeOf(address: string): Place | null {
  const chat = /^chat:([A-Za-z0-9_-]{1,64})$/.exec(address);
  if (chat) return { chat: chat[1] };
  return /^https?:\/\//.test(address) ? { web: address } : null;
}

/** The computer a picture would be asked of. None: its address is not of the web, and it is its words alone. */
export const hostOf = (address: string) => /^https?:\/\/(?:[^/\\?#]*@)?([^/\\?#]+)/i.exec(address)?.[1];
