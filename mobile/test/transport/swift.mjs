// Runs the connection's iPhone core on a Mac, with no phone: node test/transport/swift.mjs. It is the same Swift the app
// is built from, made into a package in a scratch folder with the tests in swift/, against the machine of host.mjs.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "filament-swift-"));
cpSync(at("../../modules/filament-transport/ios/core"), join(scratch, "Sources/FilamentTransport"), { recursive: true });
cpSync(at("swift"), join(scratch, "Tests/FilamentTransportTests"), { recursive: true });
writeFileSync(
  join(scratch, "Package.swift"),
  `// swift-tools-version:5.9
import PackageDescription
let package = Package(name: "FilamentTransport", platforms: [.macOS(.v13), .iOS(.v16)], targets: [
  .target(name: "FilamentTransport"),
  .testTarget(name: "FilamentTransportTests", dependencies: ["FilamentTransport"]),
])
`,
);
const host = spawn(process.execPath, [at("host.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
const [line] = await once(createInterface(host.stdout), "line");
const { origin, line: anywhere, pages, told } = JSON.parse(line);
const tests = spawn("swift", ["test", "--package-path", scratch], { stdio: "inherit", env: { ...process.env, FILAMENT_HOST: origin, FILAMENT_LINE: anywhere, FILAMENT_PAGES: pages, FILAMENT_TOLD: told } });
const [code] = await once(tests, "close");
host.stdin.end();
rmSync(scratch, { recursive: true, force: true });
process.exit(code ?? 1);
