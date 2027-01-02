// What an agent made, in the one frame it may fill: the page of the app's own around it, and what comes out of it. The
// frame's page is the agent's code: nothing it says is taken for more than it may ask, which is the desktop's rule
// (src/ui/harness/artifact-frame.js, conversation/visual.js).
import type { Page } from "../../../modules/filament-transport";
import { ART_DOMAIN, isArtifactName, lookName, passless } from "../../../../src/ui/harness/lib/artifacts.js";
import { askText } from "../../../../src/ui/harness/lib/frame-ask.js";
import { failureOf, frameDoc, HEIGHT_MAX, htmlFile, linkOf, lookFrom, type Failure, type Look } from "../../../../src/ui/harness/lib/visuals.js";
import { EARS } from "../ears";
import { dark as darkColors, light as lightColors } from "../../look/colors";

/** How the app looks: a page an agent made is drawn so too. */
export type Looks = { dark: boolean; still: boolean };

const attr = (words: string) => words.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
/** It hands on what its frame says, with whether the person touched it just now, and says to it what the app does. A link the web view stopped comes by it too: a page can press one of its own. */
const SCRIPT = `${EARS}var f=document.querySelector("iframe");
function by(){return document.activeElement===f&&!!(navigator.userActivation&&navigator.userActivation.isActive)}
function say(m){try{ears.postMessage(JSON.stringify({by:by(),says:m}))}catch(x){}}
function bring(u,n){fetch(u).then(function(r){if(!r.ok)throw 0;return r.blob()}).then(function(b){return give(b,n)}).catch(function(){give(null,"")})}
function give(b,n){if(!b)return ears.postMessage(JSON.stringify({file:""}));return b.arrayBuffer().then(function(a){ears.postMessage(JSON.stringify({file:n}));ears.postMessage(a)})}
function save(m){var made=m.file instanceof Blob;if(!by()||!(made||String(m.url).indexOf(location.origin+"/")===0))return;
var n=String(m.name||"")||"file";if(typeof filamentPhone!=="undefined")return made?give(m.file,n):bring(m.url,n);
var a=document.createElement("a");a.href=made?URL.createObjectURL(m.file):m.url;a.download=String(m.name||"");document.body.appendChild(a);a.click();a.remove();
if(made)setTimeout(function(){URL.revokeObjectURL(a.href)},60000)}
addEventListener("message",function(e){var m=e.data;if(e.source!==f.contentWindow||!m||typeof m!=="object")return;if(m.kind==="save")return save(m);
if(m.kind==="height"){if(!f.dataset.grows)return;f.style.height=Math.max(0,Math.min(${HEIGHT_MAX},Math.ceil(Number(m.h)||0)))+"px";if(f.dataset.here)return;f.dataset.here="1";m={kind:"here"}}
say(m)});
function tell(m){f.contentWindow.postMessage(m,"*")}
function link(u){say({kind:"link",href:u})}
function go(u){f.src=u}`;
/**
 * Runs in the artifact's own page before its code: a file the page would save is handed to the page around it. WebKit lets
 * no page without an origin, which one in a sandbox is, save a file it made. Libraries press a link that was never in the
 * page, by `click` or an event of their own, so both are heard there.
 */
const SAVES = `(function(){if(top===self)return;var made=new Map(),U=URL,make=U.createObjectURL,drop=U.revokeObjectURL,A=HTMLAnchorElement.prototype,press=A.click,tells=EventTarget.prototype.dispatchEvent;
U.createObjectURL=function(b){var u=make.call(U,b);if(b instanceof Blob)made.set(u,b);return u};
U.revokeObjectURL=function(u){made.delete(u);return drop.call(U,u)};
function data(u){try{var at=u.indexOf(","),head=u.slice(5,at),body=decodeURIComponent(u.slice(at+1)),coded=/;base64$/i.test(head);
if(!coded)return new Blob([body],{type:head});var raw=atob(body),bytes=new Uint8Array(raw.length);for(var i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return new Blob([bytes],{type:head.slice(0,-7)})}catch(x){return null}}
function saves(a){if(!a.hasAttribute("download"))return false;var u=a.href,file=made.get(u)||(/^data:/i.test(u)?data(u):null);
if(!file&&u.indexOf(location.origin+"/"))return false;parent.postMessage({kind:"save",name:a.download,file:file,url:file?"":u},"*");return true}
A.click=function(){if(this.isConnected||!saves(this))press.call(this)};
A.dispatchEvent=function(e){return e&&e.type==="click"&&!this.isConnected&&saves(this)?true:tells.call(this,e)};
addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[download]");if(a&&!e.defaultPrevented&&saves(a))e.preventDefault()})})()`;
const around = ({ dark }: Looks, style: string, frame: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
html,body{margin:0;height:100%;background:${(dark ? darkColors : lightColors).bg};color-scheme:${dark ? "dark" : "light"}}iframe{display:block;border:0;width:100%}${style}</style></head><body>${frame}<script>${SCRIPT}</script></body></html>`;

/** An artifact's page, at its address with its pass. */
export function artifactIn(url: string, title: string, looks: Looks): Page {
  const { origin, pathname } = new URL(url);
  return {
    from: origin, own: pathname.slice(0, pathname.indexOf("~")), inside: SAVES,
    html: around(looks, "iframe{height:100%}", `<iframe title="${attr(title)}" name="${lookName(looks.dark ? "dark" : "light", looks.still ? "reduced" : "full")}" allow="clipboard-write; fullscreen; gamepad" src="${attr(url)}"></iframe>`),
  };
}
/** What tells an artifact's page that the app looks otherwise now. */
export const lookTold = ({ dark, still }: Looks) => JSON.stringify({ filament: "look", theme: dark ? "dark" : "light", motion: still ? "reduced" : "full" });

/** The desktop's names for the phone's colors, as a drawing reads its look by them. */
function valuesOf(dark: boolean): Readonly<Record<string, string>> {
  const c = dark ? darkColors : lightColors;
  const hues = { blue: c.blue, indigo: c.indigo, purple: c.purple, pink: c.pink, red: c.red, orange: c.orange, yellow: c.yellow, green: c.green, teal: c.teal, gray: c.gray };
  return {
    "--color-foreground": c.l1, "--color-foreground-subtle": c.l2, "--color-foreground-subtlest": c.l3, "--color-background": c.bg, "--aq-card": c.card, "--color-card": c.raised,
    "--aq-hairline": c.hair, "--aq-hairline-strong": c.hair2, "--aq-accent": c.blue, "--color-on-accent": "#ffffff",
    ...Object.fromEntries(Object.entries(hues).map(([hue, color]) => [`--color-sys-${hue}`, color])),
    ...Object.fromEntries([c.blue, c.green, c.purple, c.red, c.orange, c.teal].map((color, i) => [`--color-usage-chart-${i + 1}`, color])),
    "--font": "-apple-system, system-ui, sans-serif", "--mono": "ui-monospace, Menlo, monospace", "--r": "12px", "--r-sm": "8px",
  };
}
function color(value: string) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  const [r = NaN, g = NaN, b = NaN, alpha = 1] = hex ? [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) : (/^rgba?\(([^)]*)\)$/.exec(value)?.[1] ?? "").split(",").map(Number);
  return Number.isNaN(b) ? null : { css: alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`, rgb: [r, g, b] as [number, number, number], alpha };
}
/** The look a drawing reads its colors and letters by. */
export function drawingLook({ dark, still }: Looks): Look {
  const values = valuesOf(dark);
  return lookFrom((token: string) => values[token] ?? "", { light: !dark, motion: still ? "reduced" : "full", color });
}

/** A drawing, which its code is the whole of: the page around it scrolls, and two fingers look closer. */
export const drawingIn = (code: string, title: string, looks: Looks): Page => ({
  from: "", own: "", inside: "",
  html: around(looks, "body{padding:14px 14px 40px;box-sizing:border-box}", `<iframe title="${attr(title)}" data-grows="1" sandbox="allow-scripts" srcdoc="${attr(frameDoc(code, drawingLook(looks)))}"></iframe>`),
});
/** The same as a file of its own, which opens alone in a browser. */
export const drawingFile = (code: string, title: string, looks: Looks) => htmlFile(code, drawingLook(looks), title);

export type Heard = { here: true } | { ask: string } | { link: string } | { failed: Failure } | { act: true };
/** What the frame said, as far as it may say it. What it asks is heard only as the person touched it. */
export function heard(words: string): Heard | null {
  let said: { by?: unknown; says?: any };
  try {
    said = JSON.parse(words);
  } catch {
    return null;
  }
  // Its address has its pass in it, which is for no one else.
  const m = said?.says;
  if (m?.kind === "here") return { here: true };
  // A drawing says nothing as it stands but how high it is, and what failed.
  if (m?.kind === "fail") {
    const failed = failureOf({ ...m, url: passless(m.url), message: passless(m.message) });
    return failed && { failed };
  }
  if (said?.by !== true) return null;
  const asks = m?.kind === "ask" ? askText(passless(String(m.text ?? ""))) : "";
  if (asks) return { ask: asks };
  if (m?.kind === "link") return { link: String(m.href ?? "") };
  return m?.kind === "act" ? { act: true } : null;
}

/** Where a link leads: to an artifact, by its name, where it is one's address on its machine or at `from`; or out. Null for none that is opened. */
export function linkTo(link: string, from = ""): { artifact: string } | { web: string } | null {
  const web = linkOf(link);
  if (!web) return null;
  const { hostname, origin, pathname } = new URL(web);
  const name = hostname.endsWith(`.${ART_DOMAIN}`) ? hostname.slice(0, -ART_DOMAIN.length - 1) : from && origin === from ? pathname.split("/")[1] : "";
  return isArtifactName(name) ? { artifact: name! } : { web };
}
