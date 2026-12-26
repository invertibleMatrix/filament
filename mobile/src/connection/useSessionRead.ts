import { useIsFocused } from "@react-navigation/native";
import { useEffect, useState } from "react";
import type { Device, FilamentTransport, Reply } from "../../modules/filament-transport";
import { sessionPath, verifyOwner } from "../model/session";

export type SessionSource = { native: FilamentTransport; device: Device; tab: string };
let sequence = 0;

export function useSessionRead<T>(source: SessionSource | undefined, chain: string | undefined,
  read: (reply: Reply, chain: string) => T, path?: "/api/model-routes") {
  const focused = useIsFocused();
  const [result, setResult] = useState<T | "error">();
  const [attempt, retry] = useState(0);
  const [loading, setLoading] = useState(false);
  const { native, device, tab } = source ?? {};
  useEffect(() => {
    if (!focused || !native || !device || !tab || !chain) return;
    let id = "session-read-" + ++sequence;
    let active = true;
    let pending = true;
    setLoading(true);
    async function load(transport: FilamentTransport, handle: string, chat: string) {
      try {
        const response = await transport.request(handle, id, { method: "GET", path: path ?? sessionPath(chat), tab });
        if (!active) return;
        const snapshot = read(response, chat);
        id = "session-owner-" + ++sequence;
        const owner = await transport.request(handle, id, {
          method: "GET", path: `/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=${encodeURIComponent(chat)}`, tab,
        });
        if (!active) return;
        verifyOwner(owner, chat);
        setResult(snapshot);
      } catch {
        if (active) setResult("error");
      } finally {
        pending = false;
        if (active) setLoading(false);
      }
    }
    void load(native, device.handle, chain);
    return () => {
      active = false;
      if (pending) native.cancel(id);
    };
  }, [focused, native, device, tab, chain, read, attempt, path]);
  return { result, loading, refresh: () => retry((n) => n + 1) };
}
