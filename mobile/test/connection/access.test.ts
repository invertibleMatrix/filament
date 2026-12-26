import { checkAccess, removeDevice } from "../../src/connection/access";

const device = { handle: "saved", machineId: "mac", deviceId: "phone" };
const me = {
  who: "device",
  machine: { id: "Mac", name: "Office" },
  device: { id: "phone", scope: "full" },
  desk: ["events-only"],
};
const ok = (value: unknown) => ({ status: 200, body: JSON.stringify(value) });

function connection() {
  return {
    request: jest.fn().mockResolvedValue(ok(me)),
    forget: jest.fn().mockResolvedValue(undefined),
    cancel: jest.fn(),
  };
}

it("reads the live device label, scope and capabilities again on reconnect", async () => {
  const native = connection();
  const check = () => checkAccess(native, device, new AbortController().signal);
  expect(await check()).toMatchObject({
    status: "verified",
    access: { name: "Office", machineId: "mac", scope: "full", canApprove: true },
  });
  native.request.mockResolvedValue(ok({ ...me, desk: [], device: { id: "phone", scope: "view" } }));
  const next = await check();
  expect(next).toMatchObject({ status: "verified", access: { scope: "view", canApprove: false } });
  if (next.status === "verified") expect(next.access.flags.size).toBe(0);
  expect(native.request).toHaveBeenCalledTimes(2);
  expect(native.request).toHaveBeenCalledWith("saved", expect.any(String), {
    method: "GET",
    path: "/api/remote/me",
  });
  expect(native.request.mock.calls[0][1]).not.toBe(native.request.mock.calls[1][1]);
});

it("never exposes a host response or an old scope on failed identity checks", async () => {
  const native = connection();
  for (const response of [
    ok({ ...me, who: "tailnet" }),
    ok({ ...me, machine: { id: "elsewhere" } }),
    { status: 500, body: "private response" },
  ]) {
    native.request.mockResolvedValueOnce(response);
    expect(await checkAccess(native, device, new AbortController().signal)).toEqual({
      status: "unavailable",
    });
  }
  expect(native.forget).not.toHaveBeenCalled();
});

it("drops a revoked handle and reports a failed local deletion", async () => {
  const native = connection();
  native.request.mockResolvedValue({ status: 403, body: "" });
  const check = () => checkAccess(native, device, new AbortController().signal);
  expect(await check()).toEqual({ status: "revoked", erased: true });
  expect(native.forget).toHaveBeenCalledWith("saved");
  native.forget.mockRejectedValueOnce(new Error("private"));
  expect(await check()).toEqual({ status: "revoked", erased: false });
});

it("cancels only this check on backgrounding and ignores a late result", async () => {
  const native = connection();
  const abort = new AbortController();
  const pending = checkAccess(native, device, abort.signal);
  abort.abort();
  expect(native.cancel).toHaveBeenCalledWith(native.request.mock.calls[0][1]);
  expect(await pending).toEqual({ status: "cancelled" });
  expect(await checkAccess(native, device, abort.signal)).toEqual({ status: "cancelled" });
  expect(native.request).toHaveBeenCalledTimes(1);
});

it("erases locally without contacting the host, including when offline", async () => {
  const native = connection();
  expect(await removeDevice(native, device, "erase")).toEqual({ erased: true, confirmed: false });
  expect(native.request).not.toHaveBeenCalled();
  expect(native.forget).toHaveBeenCalledWith("saved");
});

it("checks which device is signing out and only reports an acknowledged sign-out", async () => {
  const native = connection();
  native.request.mockResolvedValueOnce(ok(me)).mockResolvedValueOnce(ok({ ok: true }));
  expect(await removeDevice(native, device, "sign-out")).toEqual({ erased: true, confirmed: true });
  expect(native.request).toHaveBeenLastCalledWith("saved", expect.any(String), {
    method: "POST",
    path: "/api/remote/sign-out",
    body: "{}",
  });
  native.request.mockClear().mockResolvedValueOnce(ok({ ...me, who: "tailnet" }));
  expect(await removeDevice(native, device, "sign-out")).toEqual({ erased: true, confirmed: false });
  expect(native.request).toHaveBeenCalledTimes(1);
  expect(native.forget).toHaveBeenCalledTimes(2);
});

it("still erases on ambiguous sign-out and keeps local failures distinct", async () => {
  const native = connection();
  native.request.mockResolvedValueOnce(ok(me)).mockRejectedValueOnce(new Error("private"));
  expect(await removeDevice(native, device, "sign-out")).toEqual({ erased: true, confirmed: false });
  native.request.mockResolvedValueOnce(ok(me)).mockResolvedValueOnce(ok({ ok: false }));
  native.forget.mockRejectedValueOnce(new Error("private"));
  expect(await removeDevice(native, device, "sign-out")).toEqual({ erased: false, confirmed: false });
  expect(native.forget).toHaveBeenCalledTimes(2);
});
