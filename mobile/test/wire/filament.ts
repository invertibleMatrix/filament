// A Filament of the tests' own, on scratch data (test/transport/real.mjs), and what it can be told to do.
import { spawn } from "node:child_process";
import * as http from "node:http";
import { join } from "node:path";

export async function filament(name = "PC") {
  const there = spawn(process.execPath, ["--no-warnings", join(__dirname, "../transport/real.mjs"), name], { stdio: ["pipe", "pipe", "inherit"] });
  const { origin, print, told }: Record<string, string> = JSON.parse(await new Promise((done) => there.stdout.once("data", (line) => done(String(line)))));
  return {
    origin: origin!,
    print: print!,
    /** Asked past the app, whose own `fetch` stands in for Node's here. */
    tell: (what: string) =>
      new Promise<any>((done, fail) => {
        http.get(told + what, (res) => {
          let text = "";
          res.on("data", (piece) => (text += piece)).on("end", () => done(JSON.parse(text)));
        }).on("error", fail);
      }),
    async stop() {
      const over = new Promise((done) => there.on("close", done));
      there.stdin.end();
      await over;
    },
  };
}

export const until = async <T>(what: string, read: () => T | Promise<T>): Promise<NonNullable<T>> => {
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((done) => setTimeout(done, 25))) {
    const now = await read();
    if (now) return now;
  }
  throw new Error(`never: ${what}`);
};
