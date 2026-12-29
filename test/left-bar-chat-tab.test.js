// @ts-check
// A chat opened from the left bar opens on its Chat tab, whatever tab it was left on (the owner's words of 10-29: "if i
// open the Agents tab and click on other session and then click back it shows the agents tab again … every click
// should open the chat tab"). An address that names a view — a link, Back and Forward — still opens on that view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appSource } from "./helpers/page-source.js";

// (fails before: yes — the page's wiring runs with its own document, so it is read from its source)
test("a left-bar click opens the chat on its Chat tab, an address on the view it names", () => {
  const src = appSource();
  const bar = src.slice(src.indexOf("const sidebar = createSidebar(shell.sidebarHost, {"));
  // A row whose chat is open, a session row whose chat is not.
  // (changed with the review of 12-10: the act is done inside `leaving`, which asks a page that holds unsaved work first)
  assert.match(bar, /onSelectChat: \(id\) => void leaving\(\(\) => \{ selectChat\(id, \{ view: "chat" \}\); leaveScreen\(\); \}\),/);
  // (Its unread mark goes with the open, `markRead`: chat-open-path.)
  assert.match(bar, /onOpen: \(s\) => void leaving\(\(\) => \{\n\s*openSession\(s, \{ push: true, view: "chat" \}\);\n\s*leaveScreen\(\);\n\s*\}\),/);
  // The view asked for is the one it opens on, for a chat already open as for one opened now.
  assert.match(src, /function selectChat\(id, opts = \{\}\) \{\n(?:\s*\/\/[^\n]*\n)?\s*deskGuest\?\.close\(\);\n\s*state\.currentId = id;\n\s*const chat = chatOf\(id\);\n\s*if \(!chat\) return;\n\s*if \(opts\.view\) chat\.viewTab = opts\.view;/);
  assert.match(src, /if \(open\) \{\n\s*pushNextAddress = !!opts\.push;\n\s*selectChat\(open\.id, \{ view: opts\.view \}\);/);
  assert.match(src, /viewTab: opts\.view \|\| was\?\.viewTab \|\| "chat",/);
  // An address keeps the view it names: the route sets it.
  assert.match(src, /if \(open\) \{\n\s*open\.viewTab = route\.view;\n\s*selectChat\(open\.id\);/);
});

// (fails before: yes — the owner's of 12-07: "clicking any sub agent from the left side bar should open that sub agent
// on the right side instead of opening the Agents page"; it opened the Agents tab)
test("a thread a row of Now names opens its chat on Chat, the thread in its tile beside it", () => {
  const src = appSource();
  const bar = src.slice(src.indexOf("const sidebar = createSidebar(shell.sidebarHost, {"));
  // (changed with the review of 12-10: the act is done inside `leaving`, which asks a page that holds unsaved work first)
  const door = bar.slice(bar.indexOf("onOpenThread: (s, id) => void leaving(() => {"), bar.indexOf("onOpenFolder:"));
  assert.match(src, /const openAgentOf = \(s, id, \{ push = false \} = \{\}\) => \{\n\s*openSession\(s, \{ push, view: "chat" \}\);\n\s*rail\.openTab\(threadTabId\(id\)\);\n\s*\};/);
  // A row of another machine's list, a notification and the tray's card come by its address: the same door, the address
  // the chat's own after, so the row pressed again is heard again.
  assert.match(src, /if \(route\.agent\) \{\n\s*history\.replaceState\(null, "", routeFor\("task", \{ id: route\.id \}\)\);\n\s*narrowNav\?\.toChat\(\);\n\s*openAgentOf\(row, route\.agent\);\n\s*return;/);
  assert.match(door, /^onOpenThread: \(s, id\) => void leaving\(\(\) => \{\n\s*openAgentOf\(s, id, \{ push: true \}\);\n\s*leaveScreen\(\);\n\s*\}\),/);
  assert.doesNotMatch(door, /views\.(show|side)/, "never the Agents tab");
  // The tile it opens offers the Agents tab's Retry for a failed thread, by the same door.
  assert.match(src, /renderThreadPane\(body, \{[^\n]*again: \(aid\) => retrySubagent\(aid\) \}\);/);
  assert.match(src, /retry: \(id\) => retrySubagent\(id\),/);
});
