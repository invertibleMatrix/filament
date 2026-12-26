// @ts-check
// What a page read of the configuration, kept in step with it as it stands (HarnessV4_Settings_Plan HS-D3). It was read
// at a version; every save moves the server's version and says so on the events stream (`config-changed`). A newer
// version is someone else's change — another window's, a sign-in's — unless this page made it: the page then reads
// again. A version heard while a write of the page is on its way waits for that write's answer, which holds it.

/**
 * @param {{ reload: () => Promise<number | null> }} io  `reload` reads what the page holds again and answers its version
 */
export function followConfig(io) {
  /** The version the page holds. */
  let version = 0;
  /** The newest version the server said. */
  let newest = 0;
  /** This page's writes on their way. */
  let writing = 0;
  let checking = false;

  /** What the server says now, against what the page holds; once more when a newer version was heard meanwhile. */
  const check = async () => {
    if (checking || writing || newest <= version) return;
    checking = true;
    const asked = newest;
    try {
      const v = await io.reload();
      if (v != null) {
        version = v;
        newest = Math.max(newest, v);
      }
    } catch {
      // The read failed (Filament restarting): the next version heard, or the stream's reconnect, asks again.
      return;
    } finally {
      checking = false;
    }
    if (newest > asked) check();
  };

  return {
    /** The version a write names. */
    base: () => version,
    /** The page holds the configuration as of `v`: a read, or a write's answer. @param {number} v */
    loaded(v) {
      version = v;
      newest = Math.max(newest, v);
    },
    /** A write of this page made `v`, and the page put its answer into what it holds: taken only when it follows straight
     *  on, so a change that landed between is read. @param {number} v */
    adopt(v) {
      if (Number.isInteger(v) && v === version + 1) version = v;
      newest = Math.max(newest, Number(v) || 0);
    },
    /** The events stream said a save. @param {number} v */
    heard(v) {
      if (!Number.isInteger(v)) return;
      newest = Math.max(newest, v);
      check();
    },
    /**
     * Run one of this page's writes; what the stream says meanwhile waits for its answer.
     * @template T @param {() => Promise<T>} fn @returns {Promise<T>}
     */
    async own(fn) {
      writing += 1;
      try {
        return await fn();
      } finally {
        writing -= 1;
        check();
      }
    },
  };
}
