import { reviewPairing, type PairingInput } from "../../src/connection/pairing";

const fp = "1ab02fe4".repeat(8);
const fingerprint = "1A:B0:2F:E4:".repeat(8).slice(0, -1);
const origin = "https://192.0.2.10:20343";
const link = `${origin}/ui/pair.html#code=TEST-APP2&fp=${fp}`;
const name = "My phone";
const manual = { address: "192.0.2.10:20343", name, fingerprint, code: "test app2" };
const device = { handle: "local", machineId: "mac", deviceId: "phone" };

it("shows the same review for the host's QR format and a manually entered device", async () => {
  for (const input of [{ link, name }, manual]) {
    const review = reviewPairing(input);
    expect(review).toMatchObject({ origin, fingerprint, name });
    expect(JSON.stringify(review)).not.toMatch(/TEST|APP2|#code/i);
    const transport = { pair: jest.fn().mockResolvedValue(device) };
    await expect(review.pair(transport, null)).rejects.toThrow(/confirm/i);
    expect(transport.pair).not.toHaveBeenCalled();
    await expect(review.pair(transport, review)).resolves.toEqual(device);
    expect(transport.pair).toHaveBeenCalledWith({ origin, fingerprint, name, code: "TESTAPP2" });
  }
});

it("reviews and submits the device name the host will display", async () => {
  const transport = { pair: jest.fn().mockResolvedValue(device) };
  for (const input of [" Phone  [SE] ", "Phone\u00a0 ［SE］"]) {
    const review = reviewPairing({ ...manual, name: input });
    expect(review.name).toBe("Phone (SE)");
    await review.pair(transport, review);
    expect(transport.pair).toHaveBeenLastCalledWith(expect.objectContaining({ name: review.name }));
  }
  for (const name of ["Phone\tSE", "Phone\u200b", "x".repeat(65)]) {
    expect(() => reviewPairing({ ...manual, name })).toThrow("Invalid Filament device name");
  }
});

it("requires fresh confirmation after editing or scanning again, even with the same link", async () => {
  const confirmed = reviewPairing({ link, name });
  const transport = { pair: jest.fn() };
  for (const input of [
    { link, name },
    { ...manual, code: "TEST-APP3" },
    { ...manual, fingerprint: "AA".repeat(32) },
    { ...manual, name: "Other phone" },
    { ...manual, address: "other.local:20343" },
  ]) {
    await expect(reviewPairing(input).pair(transport, confirmed)).rejects.toThrow(/confirm/i);
  }
  expect(transport.pair).not.toHaveBeenCalled();
});

it("consumes confirmation once even when the native result is uncertain", async () => {
  const review = reviewPairing(manual);
  const transport = { pair: jest.fn().mockRejectedValue(new Error(link)) };
  const pending = review.pair(transport, review);
  await expect(review.pair(transport, review)).rejects.toThrow(/already/i);
  await expect(pending).rejects.toThrow(/^Could not pair/);
  await expect(review.pair(transport, review)).rejects.toThrow(/already/i);
  expect(transport.pair).toHaveBeenCalledTimes(1);
});

it("rejects non-LAN links, ambiguous fragments and malformed manual fields without echoing input", () => {
  const invalid: PairingInput[] = [
    ...[
      link.replace("https:", "http:"),
      link.replace("/ui/pair.html", "/other"),
      link.replace("/ui/", "/other/../ui/"),
      link.replace("#", "?"),
      link.replace("#", "?debug=1#"),
      link.split("&")[0],
      link + "&code=TEST-APP3",
      link + "&fp=" + fp,
      link + "&name=unknown",
      link.replace("TEST-APP2", "TEST-%0AAPP2"),
    ].map((link) => ({ link, name })),
    ...[
      "http://example.local",
      "https://user@host",
      "https://@host",
      "https://host:65536",
      "https://host:0",
      "https://host:",
      "127.1",
      "0x7f000001",
      "192.0.2.999",
      "a..b",
      "host/path",
      "host#fragment",
      "host?param",
      "host\\other",
      "a\nb",
      "host%40name",
    ].map((address) => ({ ...manual, address })),
    { ...manual, fingerprint: fp.slice(1) },
    { ...manual, fingerprint: fp + "!" },
    { ...manual, code: "TEST-O0I1" },
    { ...manual, code: "TESTAPP2!" },
    { ...manual, name: " " },
    { ...manual, name: "Phone\nOther" },
  ];
  for (const input of invalid) {
    expect(() => reviewPairing(input)).toThrow(
      /^Invalid Filament (address|link|code|fingerprint|device name)$/,
    );
  }
});
