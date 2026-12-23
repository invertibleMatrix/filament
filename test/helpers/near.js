// @ts-check
// An IntersectionObserver a test fires by hand: what the page watches is near the screen once the test says so.

/** `atOnce`: what is near as soon as it is watched. @param {(el: any) => boolean} [atOnce] */
export function nearByHand(atOnce = () => false) {
  /** @type {Set<Near>} */
  const all = new Set();
  class Near {
    /** @param {(entries: any[]) => void} cb */
    constructor(cb) {
      this.cb = cb;
      /** @type {Set<any>} */
      this.watched = new Set();
      all.add(this);
    }
    /** @param {any} el */
    observe(el) {
      this.watched.add(el);
      if (atOnce(el)) this.cb([{ isIntersecting: true, target: el }]);
    }
    /** @param {any} el */
    unobserve(el) {
      this.watched.delete(el);
    }
    disconnect() {
      this.watched.clear();
    }
  }
  return {
    Near,
    /** The reader scrolls near these, together. @param {...any} els */
    near(...els) {
      for (const o of [...all]) {
        const seen = els.filter((el) => o.watched.has(el));
        if (seen.length) o.cb(seen.map((target) => ({ isIntersecting: true, target })));
      }
    },
  };
}
