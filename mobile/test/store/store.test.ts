import { createStore, derive, steady } from "../../src/store/store";

it("hands back each piece that says what it said before, and the whole where every one does", () => {
  const was = { a: { list: [1, { deep: "x" }] }, b: { at: 1 }, c: undefined as string | undefined };
  expect(steady(was, structuredClone(was))).toBe(was);
  const next = steady(was, { a: { list: [1, { deep: "x" }] }, b: { at: 2 }, c: undefined });
  expect(next).toEqual({ a: was.a, b: { at: 2 }, c: undefined });
  expect(next.a).toBe(was.a);
  // One less, one more and one of another kind are no longer the same.
  expect(steady<number[]>([1, 2], [1])).toEqual([1]);
  expect(steady<object>({ a: 1 }, { b: undefined })).toEqual({ b: undefined });
  expect(steady<object>([1], { 0: 1 })).toEqual({ 0: 1 });
  expect(steady<object | null>({ a: 1 }, null)).toBeNull();
  const first = { a: 1 };
  expect(steady(undefined, first)).toBe(first);
});

it("tells of a change, and of nothing where none was made", () => {
  const store = createStore({ a: 1, list: ["x"] });
  const heard = jest.fn();
  const stop = store.subscribe(heard);
  store.set({ a: 1 });
  expect(heard).not.toHaveBeenCalled();
  const { list } = store.get();
  store.set((now) => ({ a: now.a + 1 }));
  expect(heard).toHaveBeenCalledTimes(1);
  expect(store.get()).toEqual({ a: 2, list: ["x"] });
  expect(store.get().list).toBe(list);
  stop();
  store.set({ a: 9 });
  expect(heard).toHaveBeenCalledTimes(1);
});

it("works a thing out once for each change, and hands over what it made before", () => {
  const store = createStore({ n: 1 });
  const work = jest.fn((was?: number[]) => [...(was ?? []), store.get().n]);
  const made = derive([store], work);
  expect(made.get()).toBe(made.get());
  expect(work).toHaveBeenCalledTimes(1);
  store.set({ n: 2 });
  expect(made.get()).toEqual([1, 2]);
});

it("stands still while held and catches up when let go", () => {
  const store = createStore({ n: 1 });
  const made = derive([store], () => store.get().n);
  const heard = jest.fn();
  made.subscribe(heard);
  made.hold(true);
  store.set({ n: 2 });
  store.set({ n: 3 });
  expect(made.get()).toBe(1);
  expect(heard).not.toHaveBeenCalled();
  made.hold(false);
  expect(heard).toHaveBeenCalledTimes(1);
  expect(made.get()).toBe(3);
  made.hold(false);
  expect(heard).toHaveBeenCalledTimes(1);
});
