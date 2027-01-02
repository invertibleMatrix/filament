// The page a terminal is drawn in: the desktop's own engine, xterm, in a web view that reaches nothing. The engine is
// read from the machine whose terminal it is, as its own page reads it. What comes and goes is JSON: `Told` to the page,
// `PageSaid` from it. Nobody types in the page: the phone's keyboard is over it (../keyboard/Typing.tsx).
import type { Page } from "../../../modules/filament-transport";
import type { Line } from "../../wire/line";
import { EARS } from "../ears";
import { dark as darkColors, light as lightColors } from "../../look/colors";

export type Told =
  /** What a terminal prints; `back`: printed before this was looked at, so that what it asks of a terminal is answered by nobody now. */
  | { out: string } | { back: string }
  /** Another stream of it begins: all of it comes again. */
  | { fresh: true }
  /** The size its shell has, which is drawn as it is. */
  | { size: [number, number] }
  /** The size is this phone's from here on. */
  | { mine: true }
  /** The Windows console behind it, as it says it. */
  | { windows: { backend: string; buildNumber: number } }
  /** Its text lies there to be chosen from, or the terminal again. */
  | { choose: boolean }
  /** What stands on the screen is asked for. */
  | { read: true }
  /** The person wrote: the end of it is shown. */
  | { end: true }
  | { look: ReturnType<typeof lookOf> }
  | { letters: number };
export type PageSaid = {
  /** It is there, and may be told. */
  up?: true;
  /** All it was told is drawn. */
  did?: true;
  /** What goes to the program: an answer of the terminal's, a press the program asked to hear of. */
  in?: string;
  size?: [number, number];
  app?: boolean; whole?: boolean;
  tap?: true;
  /** A finger rested there. */
  hold?: [number, number];
  read?: string;
};

export const LETTERS = { least: 9, first: 13, most: 22 };
/** About what fits in a place of that size, before a page has measured it: a shell begins in its own width, or its first line breaks. */
export const cellsIn = (width: number, height: number, letters: number) => ({ cols: Math.floor((width - 12) / (letters * 0.6172)), rows: Math.floor(height / (letters * 1.3)) });
/** The sixteen colors a program names, as the desktop draws them (harness.css `--color-terminal-*`). */
const INKS = {
  dark: ["#363636", "#ff5c5c", "#46bf72", "#ff8a30", "#4099ff", "#7b5ce5", "#42c8c8", "#adadad", "#747474", "#ff9999", "#87d9a4", "#ffb26b", "#80beff", "#a888f2", "#8ee5e5", "#f8f8f8"],
  light: ["#5c5c5c", "#e03131", "#1e8a3e", "#b35f00", "#0b7fff", "#9e77ed", "#087f7f", "#767676", "#888888", "#e03131", "#1e8a3e", "#b35f00", "#0066dd", "#9e77ed", "#087f7f", "#0d0d0d"],
};
const NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
export function lookOf(dark: boolean) {
  const inks = dark ? INKS.dark : INKS.light;
  const ground = (dark ? darkColors : lightColors).bg;
  return {
    background: ground, foreground: dark ? "#e4e4e6" : "#1d1d1f", cursor: dark ? "#f8f8f8" : "#0d0d0d", cursorAccent: ground,
    selectionBackground: dark ? "rgba(64,153,255,.28)" : "rgba(11,127,255,.22)",
    ...Object.fromEntries(NAMES.flatMap((name, i) => [[name, inks[i]!], [`bright${name[0]!.toUpperCase()}${name.slice(1)}`, inks[i + 8]!]])),
  };
}

/** The least a shell is given, as its machine holds it (src/services/terminal.js). */
const LEAST = { cols: 20, rows: 4 };
/** How long the page's room rests before the shell is given it: the keyboard slides up through many. */
const REST_MS = 140;
const HOLD_MS = 450;

const SCRIPT = `(function(){${EARS}
var box=document.getElementById("box"),pick=document.getElementById("pick"),letters=${LETTERS.first},mine=false,theirs=null,sent="",mute=0,modes="",ends=false;
function say(m){ears.postMessage(JSON.stringify(m))}
var term=new Terminal({fontFamily:"ui-monospace, Menlo, monospace",fontSize:letters,scrollback:4000,theme:LOOK,screenReaderMode:READS,cursorBlink:false,cursorInactiveStyle:"block"});
term.open(box);
// The phone's own keyboard is over the page: nothing in here may call up the web view's.
term.textarea.disabled=true;
// It shows its cursor from the first time it is given the keyboard, which it never is.
term._core.coreService.isCursorInitialized=true;
function answer(d){if(!mute)say({in:d})}
term.onData(answer);term.onBinary(answer);
function cell(){return term._core._renderService.dimensions.css.cell}
function grid(c,r){if(c!==term.cols||r!==term.rows)term.resize(c,r)}
function lay(){
  var w=box.clientWidth,h=box.clientHeight;
  if(!w||!h)return;
  if(mine){
    term.options.fontSize=letters;
    var c=Math.floor(w/cell().width),r=Math.floor(h/cell().height);
    if(!(c>=${LEAST.cols}&&r>=${LEAST.rows}))return;
    grid(c,r);box.scrollLeft=0;
    if(sent!==c+"x"+r){sent=c+"x"+r;say({size:[c,r]})}
  }else if(theirs){
    term.options.fontSize=letters;
    var by=Math.min(w/cell().width/theirs[0],h/cell().height/theirs[1]);
    if(by<1)term.options.fontSize=Math.max(${LETTERS.least},Math.floor(letters*by*2)/2);
    grid(theirs[0],theirs[1]);
  }
  follow();
}
// One of another screen that is still taller than this shows the line it writes on.
function follow(){
  var high=cell().height,past=0;
  if(!mine&&theirs)past=Math.max(0,high*(term.buffer.active.cursorY+1)-box.clientHeight);
  term.element.style.marginTop=past?-past+"px":"";
}
var rest;new ResizeObserver(function(){if(ends)pick.scrollTop=pick.scrollHeight;clearTimeout(rest);rest=setTimeout(lay,${REST_MS})}).observe(box);
function told(m){
  if(m.out!==undefined)term.write(m.out);
  else if(m.back!==undefined){mute++;term.write(m.back,function(){mute--})}
  else if(m.fresh){term.reset();sent=""}
  else if(m.size){theirs=m.size;mine=false;lay()}
  else if(m.mine){mine=true;sent="";lay()}
  else if(m.windows)term.options.windowsPty=m.windows;
  else if(m.look){term.options.theme=m.look;document.body.style.background=m.look.background;document.body.style.color=m.look.foreground}
  else if(m.letters){letters=m.letters;lay()}
  else if(m.end)term.scrollToBottom();
  else if(m.choose!==undefined)choose(m.choose);
  else if(m.read)say({read:text(term.buffer.active.viewportY,term.rows)});
}
window.tell=function(m){m.all.forEach(told);term.write("",function(){
  follow();
  var now={app:term.modes.applicationCursorKeysMode,whole:term.modes.bracketedPasteMode},as=JSON.stringify(now);
  if(as!==modes){modes=as;say(now)}
  say({did:true})})};
function text(from,many){
  var b=term.buffer.active,all=[];
  for(var i=from;i<Math.min(b.length,from+many);i++){var l=b.getLine(i),s=l.translateToString(!(b.getLine(i+1)||{}).isWrapped);if(l.isWrapped&&all.length)all[all.length-1]+=s;else all.push(s)}
  return all.join("\\n").replace(/\\s+$/,"");
}
function choose(on){
  if(on){pick.textContent=text(0,term.buffer.active.length);pick.style.display="block";pick.scrollTop=pick.scrollHeight;ends=true}
  else{ends=false;getSelection().removeAllRanges();pick.style.display="none";pick.textContent=""}
}
pick.addEventListener("touchstart",function(){ends=false},{passive:true});
// A finger scrolls as a wheel does: the lines behind, a pager's page, or what a program does with a wheel.
var at=null,held,speed=0,frame;
function wheel(dy,x,y){term.element.querySelector(".xterm-screen").dispatchEvent(new WheelEvent("wheel",{deltaY:dy,deltaMode:0,clientX:x,clientY:y,bubbles:true,cancelable:true}))}
function glide(){if(Math.abs(speed)<0.02)return;wheel(speed*16,at0.x,at0.y);speed*=0.955;frame=requestAnimationFrame(glide)}
var at0={x:0,y:0};
box.addEventListener("touchstart",function(e){
  e.stopPropagation();cancelAnimationFrame(frame);clearTimeout(held);
  if(e.touches.length>1){at=null;return}
  var t=e.touches[0];at={x:t.clientX,y:t.clientY,when:e.timeStamp,moved:false,stops:Math.abs(speed)>0.02};at0={x:t.clientX,y:t.clientY};speed=0;
  held=setTimeout(function(){if(at&&!at.moved){say({hold:[at0.x,at0.y]});at=null}},${HOLD_MS});
},{capture:true,passive:true});
box.addEventListener("touchmove",function(e){
  e.stopPropagation();e.preventDefault();
  if(!at)return;
  var t=e.touches[0],dx=at.x-t.clientX,dy=at.y-t.clientY;
  if(!at.moved&&Math.hypot(dx,dy)<8)return;
  if(!at.moved){at.moved=true;at.x=t.clientX;at.y=t.clientY;at.when=e.timeStamp;clearTimeout(held);return}
  var took=Math.max(1,e.timeStamp-at.when);
  speed=0.6*(dy/took)+0.4*speed;box.scrollLeft+=dx;wheel(dy,at0.x,at0.y);
  at.x=t.clientX;at.y=t.clientY;at.when=e.timeStamp;
},{capture:true,passive:false});
box.addEventListener("touchend",function(e){
  e.stopPropagation();e.preventDefault();clearTimeout(held);
  var was=at;at=null;
  if(!was)return;
  if(was.moved){if(e.timeStamp-was.when<60)frame=requestAnimationFrame(glide);else speed=0;return}
  if(was.stops)return;
  if(term.modes.mouseTrackingMode!=="none")["mousedown","mouseup"].forEach(function(k){term.element.querySelector(".xterm-screen").dispatchEvent(new MouseEvent(k,{clientX:at0.x,clientY:at0.y,button:0,buttons:k==="mousedown"?1:0,bubbles:true,cancelable:true}))});
  say({tap:true});
},{capture:true,passive:false});
box.addEventListener("touchcancel",function(){clearTimeout(held);at=null},{capture:true});
lay();say({up:true});
})()`;

/** The engine's code never ends the script it stands in. */
const inside = (code: string) => code.replace(/<\/(script|style)/gi, "<\\/$1");
export type Engine = { code: string; style: string };
export function pageOf({ code, style }: Engine, dark: boolean, reads = false): Page {
  const look = lookOf(dark);
  return {
    from: "", own: "", inside: "",
    html: `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no"><style>${inside(style)}
html,body{margin:0;height:100%;overflow:hidden;background:${look.background};color:${look.foreground};-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-text-size-adjust:none}
#box{position:absolute;inset:0 6px;overflow:hidden;touch-action:none}.xterm-viewport{overflow:hidden!important;background:transparent!important}.xterm-helper-textarea{display:none}
#pick{display:none;position:absolute;inset:0;margin:0;padding:8px 10px 24px;overflow:auto;-webkit-overflow-scrolling:touch;background:inherit;font:${LETTERS.first}px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}</style></head>
<body><div id="box"></div><pre id="pick"></pre><script>${inside(code)}</script><script>var LOOK=${JSON.stringify(look)},READS=${reads};${SCRIPT}</script></body></html>`,
  };
}

const AT = "/ui/harness/vendor/xterm/xterm";
/** Each machine's own, for as long as the app runs. */
const engines = new WeakMap<object, Promise<Engine>>();
export function engineOf(line: Pick<Line, "request">): Promise<Engine> {
  const had = engines.get(line);
  if (had) return had;
  const read = async (end: string) => {
    const { status, body } = await line.request(`${AT}.${end}`);
    if (status !== 200 || !body) throw new Error("Its computer did not hand over what draws a terminal.");
    return body;
  };
  const made = Promise.all([read("js"), read("css")]).then(([code, style]) => ({ code, style }));
  engines.set(line, made);
  made.catch(() => engines.delete(line));
  return made;
}

export function saidIn(words: string): PageSaid {
  try {
    return (JSON.parse(words) as PageSaid | null) ?? {};
  } catch {
    return {};
  }
}
