// @ts-check
// An ended sub-agent's conversation, once its chat keeps it in the archive: `convo` is then read from there when it is
// asked for, and held no longer than whoever asked holds it. A chat's sub-agents wait days for a next message that
// mostly never comes; held in memory, a day's conversations were a hundred megabytes, read back at every start (12-26).

/** Those whose conversation is at rest. @type {WeakSet<object>} */
const resting = new WeakSet();
/** Whether its conversation is in the archive alone: nothing of it is held, and asking for it reads it. @param {object} sa */
export const atRestOf = (sa) => resting.has(sa);

/**
 * Its conversation goes to rest: `read` brings it back whole, or null where the archive keeps it no more. The next one
 * set stands in its place. @param {{ convo: any[] }} sa @param {() => any[] | null} read
 */
export function restConvo(sa, read) {
  /** @type {WeakRef<any[]> | null} */
  let held = null;
  resting.add(sa);
  Object.defineProperty(sa, "convo", {
    configurable: true,
    enumerable: true,
    get() {
      const had = held?.deref();
      if (had) return had;
      const convo = read() ?? [];
      held = new WeakRef(convo);
      return convo;
    },
    set(convo) {
      resting.delete(sa);
      Object.defineProperty(sa, "convo", { configurable: true, enumerable: true, writable: true, value: convo });
    },
  });
}
