// @ts-check
// The page a website frames to open Filament's chat for its visitor (http/embed-door.js): the ticket the website signed
// comes after the `#` of its address, which no server or log is sent, and is given for the visit's cookie; then the chat.
const said = /** @type {HTMLElement} */ (document.getElementById("embed-said"));
/** @param {string} words */
const fail = (words) => {
  said.textContent = words;
  said.classList.add("is-err");
};

const ticket = new URLSearchParams(location.hash.slice(1)).get("ticket") || "";
history.replaceState(null, "", location.pathname);
if (!ticket) fail("Open this chat from its website.");
else
  try {
    const r = await fetch("/embed/enter", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticket }) });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.to) location.replace(j.to);
    else fail(`The chat could not be opened: ${j?.error || `Filament answered ${r.status}`}.`);
  } catch {
    fail("The chat could not be reached. Open it from its website again.");
  }
