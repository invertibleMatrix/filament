import { codeOf, hostOf, onTailnet, printLines, readAddress, readScan } from "../../src/machines/link";

const PRINT = "4C1F9AE077B25D08A36EF129C48B10DE53970ABC621DF845E9307EC1842B96AF";
const LAN = `https://192.168.1.24:20343/ui/pair.html#code=K7QM-4XTB&fp=${PRINT}`;

it("reads a computer's link, on its network and on the tailnet", () => {
  expect(readScan(LAN)).toMatchObject({ origin: "https://192.168.1.24:20343", print: PRINT.toLowerCase(), code: "K7QM-4XTB" });
  const far = readScan("https://MacBook-Pro.tail51c2.ts.net/ui/pair.html#code=K7QM-4XTB");
  expect(far).toMatchObject({ origin: "https://macbook-pro.tail51c2.ts.net", code: "K7QM-4XTB" });
  expect(far).not.toHaveProperty("print");
});

it("tells another code from one of a computer's", () => {
  for (const other of ["", "WIFI:S:home;T:WPA;P:secret;;", "https://example.com", `https://example.com/#code=K7QM-4XTB`, LAN.replace("K7QM-4XTB", "K7QM"), "K7QM-4XTB"]) expect(readScan(other)).toBe("other");
  expect(readScan("http://127.0.0.1:20300/ui/pair.html#code=K7QM-4XTB&name=filament-0123456789ab")).toBe("plain");
});

it("takes an address as a person types it", () => {
  const at = (text: string) => readAddress(text)?.origin;
  expect(at("192.168.1.24")).toBe("https://192.168.1.24:20343");
  expect(at(" 192.168.1.24:4000 ")).toBe("https://192.168.1.24:4000");
  expect(at("https://192.168.1.24")).toBe("https://192.168.1.24");
  expect(at("https://192.168.1.24:443/")).toBe("https://192.168.1.24");
  expect(at("Main-PC.local")).toBe("https://main-pc.local:20343");
  expect(at("pc.tail51c2.ts.net")).toBe("https://pc.tail51c2.ts.net");
  expect(at("[fd7a:115c::1]:20343")).toBe("https://[fd7a:115c::1]:20343");
  for (const none of ["", "two words", "https://", "me@192.168.1.24", "https://me:pass@192.168.1.24", "ftp://192.168.1.24", "192.168.1.24:port"]) expect(readAddress(none)).toBeNull();
  expect(readAddress("http://192.168.1.24:20300")).toMatchObject({ plain: true });
  expect(readAddress(LAN)).toMatchObject({ print: PRINT.toLowerCase(), code: "K7QM-4XTB", plain: false });
  // Half a fingerprint proves nothing.
  expect(readAddress(LAN.slice(0, -2))).not.toHaveProperty("print");
});

it("writes a code as the computer does, while it is typed", () => {
  expect(["k7", "k7qm", "k7qm4", "k7qm 4xtb", "K7QM-4XTB", "k7qm-4xtbzz"].map(codeOf)).toEqual(["K7", "K7QM", "K7QM-4", "K7QM-4XTB", "K7QM-4XTB", "K7QM-4XTB"]);
});

it("shows a fingerprint as the computer does", () => {
  expect(printLines(PRINT.toLowerCase())).toEqual(["4C:1F:9A:E0:77:B2:5D:08", "A3:6E:F1:29:C4:8B:10:DE", "53:97:0A:BC:62:1D:F8:45", "E9:30:7E:C1:84:2B:96:AF"]);
});

it("knows a tailnet's name from one that only looks like it", () => {
  expect(["https://pc.tail1.ts.net", "https://pc.tail1.ts.net:8443"].map(onTailnet)).toEqual([true, true]);
  expect(["https://ts.net.example.com", "https://pc.ts.network", "https://192.168.1.2:20343"].map(onTailnet)).toEqual([false, false, false]);
  expect(["https://192.168.1.2:20343", "https://[fd7a::1]:20343", "https://pc.tail1.ts.net"].map(hostOf)).toEqual(["192.168.1.2", "[fd7a::1]", "pc.tail1.ts.net"]);
});
