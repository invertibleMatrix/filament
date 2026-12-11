// @ts-check
// The packed app's two entries made one file each, in place (electron-builder.yml's afterPack, before the app is signed
// and its installer made): bin/filament.js — the server and the command line — and desktop/main.js, the desktop app.
// A start opened each module of its own as a file of its own, 627 for the server and 129 for the desktop app, and
// Windows' scanner reads each the first time it is opened after its signatures change, several times a day: the
// owner's starts of 12-10 and 12-11 spent 6 to 7 s loading the server's modules alone (6.9 s measured cold, 0.45 s warm),
// where one file is scanned in 0.2 s and loads in 0.16 s warm. Everything else stays as it is beside them — src/ for the
// workers and scripts started as programs of their own, the pages, the docs —, and the checkout is never touched: tests
// and `npm run desktop` run its modules as they are.
//
// Each module keeps its own place: `import.meta.url`, which a module finds its files by (the docs, the pages, a worker's
// script, package.json), is its own file's address in the bundle as it was before, never the bundle's. One that reads
// `import.meta.dirname`, `filename` or `resolve` stops the build: say it by `import.meta.url`.
import { realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { build } from "esbuild";
import { isMain } from "./check-memory-bundle.mjs";

/** The app's entries made one file each, as paths below the app's folder. */
export const ENTRIES = ["bin/filament.js", "desktop/main.js"];

/** What a module may not read of import.meta in the bundle: its value would be the bundle's, not the module's. */
const UNKEPT = /\bimport\.meta\.(dirname|filename|resolve)\b/;
const OWN_URL = /\bimport\.meta\.url\b/;

/**
 * esbuild's plugin that gives each of the app's modules its own `import.meta.url` in a bundle written at `out`: the
 * module's address, relative to the bundle's own, so the app reads the same files wherever it is installed.
 * @param {string} appDir @param {string} out @returns {import("esbuild").Plugin}
 */
export function ownPlace(appDir, out) {
  // esbuild names each module by its real path: the app's folder and the bundle's by theirs, a link on the way (a
  // Mac's /var, /private/var's) taken as esbuild takes it.
  const app = realpathSync(appDir);
  const at = join(realpathSync(dirname(out)), basename(out));
  return {
    name: "own-place",
    setup(b) {
      b.onLoad({ filter: /\.m?js$/ }, async (a) => {
        const rel = relative(app, a.path);
        if (rel.startsWith("..") || isAbsolute(rel)) return { errors: [{ text: `${a.path} is no module of the app at ${app}: the bundle would read it from where it was built` }] };
        if (rel.split(/[\\/]/).includes("node_modules")) return undefined;
        const text = await readFile(a.path, "utf8");
        const unkept = UNKEPT.exec(text);
        if (unkept) return { errors: [{ text: `${rel} reads ${unkept[0]}, whose value in the bundle would be the bundle's: say it by import.meta.url` }] };
        if (!OWN_URL.test(text)) return { contents: text, loader: "js" };
        const from = relative(dirname(at), a.path).split("\\").join("/");
        const own = `new URL(${JSON.stringify(from.startsWith(".") ? from : `./${from}`)}, import.meta.url).href`;
        return { contents: text.replace(new RegExp(OWN_URL.source, "g"), own), loader: "js" };
      });
    },
  };
}

/**
 * Each entry of the app at `appDir` made one file in its own place: all built first from the modules as they are, then
 * written, so no build reads another's output. Its packages (node-pty) and Electron stay imports of their own; names are
 * kept, so a class or function says its own name. The files built and the modules each holds.
 * @param {{ appDir: string, entries?: string[], say?: (line: string) => void }} o
 * @returns {Promise<{ entry: string, modules: number, bytes: number }[]>}
 */
export async function bundleEntries({ appDir, entries = ENTRIES, say = () => {} }) {
  const built = [];
  for (const entry of entries) {
    const out = join(appDir, entry);
    const r = await build({
      entryPoints: [realpathSync(out)],
      outfile: realpathSync(out),
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      external: ["electron"],
      keepNames: true,
      write: false,
      metafile: true,
      logLevel: "silent",
      plugins: [ownPlace(appDir, out)],
    });
    // One file: no source map, no chunks.
    const [file] = r.outputFiles;
    built.push({ entry, out, text: file.contents, modules: Object.keys(r.metafile.inputs).length });
  }
  for (const b of built) await writeFile(b.out, b.text);
  for (const b of built) say(`${b.entry}: ${b.modules} modules in one file (${(b.text.length / 1048576).toFixed(1)} MB)`);
  return built.map((b) => ({ entry: b.entry, modules: b.modules, bytes: b.text.length }));
}

/**
 * electron-builder's afterPack: the app it just packed, its entries made one file each before it is signed.
 * @param {{ appOutDir: string, packager: { getResourcesDir: (appOutDir: string) => string } }} context
 */
export default async function afterPack(context) {
  await bundleEntries({ appDir: join(context.packager.getResourcesDir(context.appOutDir), "app"), say: (l) => console.log(`  • ${l}`) });
}

if (isMain(import.meta.url)) {
  const appDir = process.argv[2];
  if (!appDir) {
    console.error("usage: node scripts/bundle-entries.mjs <a packed app's folder: resources/app>");
    process.exitCode = 1;
  } else await bundleEntries({ appDir, say: console.log });
}
