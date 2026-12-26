// Keep room for event streams and the foreground chat on the shared native transport.
export function readSlots(capacity: number) {
  let free = capacity;
  const waiting = new Set<() => void>();

  return async function slot<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T> {
    if (signal.aborted) throw new Error("Closed");
    if (free) free--;
    else await new Promise<void>((resolve, reject) => {
      const cancel = () => {
        waiting.delete(next);
        reject(new Error("Closed"));
      };
      const next = () => {
        signal.removeEventListener("abort", cancel);
        resolve();
      };
      waiting.add(next);
      signal.addEventListener("abort", cancel, { once: true });
    });
    let cancel: (() => void) | undefined;
    try {
      if (signal.aborted) throw new Error("Closed");
      // A cancelled native operation may still be unwinding after the machine is gone.
      return await new Promise<T>((resolve, reject) => {
        cancel = () => reject(new Error("Closed"));
        signal.addEventListener("abort", cancel, { once: true });
        read().then(resolve, reject);
      });
    } finally {
      if (cancel) signal.removeEventListener("abort", cancel);
      const next = waiting.values().next().value;
      if (next) {
        waiting.delete(next);
        next();
      } else free++;
    }
  };
}
