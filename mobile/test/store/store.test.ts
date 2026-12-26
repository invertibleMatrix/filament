import { createStore, derive } from "../../src/store/store";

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
