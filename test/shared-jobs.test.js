"use strict";

// Jobs using shared objects from several threads at once.

const assert = require("node:assert/strict");
const path = require("node:path");
const { before, describe, test } = require("node:test");
const nt = require("..");
const { runIsolated, tempProject } = require("./helpers");

// A directory of its own, because test files run concurrently and builds share it.
const FIXTURE = path.join(__dirname, "fixtures", "shared", "jobs.ts");
const THREADS = 8;

async function run(name, ...args) {
  const handle = nt.spawn(name, ...args);
  await nt.join([handle]);
  return nt.threadResult(handle);
}

async function runMany(count, name, ...args) {
  const handles = Array.from({ length: count }, () => nt.spawn(name, ...args));
  await nt.join(handles);
  return handles.map(nt.threadResult);
}

before(() => nt.loadJobs(FIXTURE));

describe("data", () => {
  test("SharedInt additions from many threads all count", async () => {
    const counter = new nt.SharedInt(5);
    const results = await runMany(THREADS, "increment", counter, 20_000);
    assert.equal(counter.get(), 5 + THREADS * 20_000);
    assert.equal(Math.max(...results), counter.get());
  });

  test("SharedArrayBuffer bytes travel both ways", async () => {
    const buffer = new nt.SharedArrayBuffer(8);
    buffer.write(0, Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
    assert.equal(await run("squareBytes", buffer, 2, 3), 3);
    assert.deepEqual([...buffer.read(0, 8)], [1, 2, 9, 16, 25, 6, 7, 8]);
    assert.equal(await run("squareBytes", buffer, 6, 100), 2); // reads are clamped
    assert.equal(await run("squareBytes", buffer, 8, 1), 0);
  });

  test("SharedArrayBuffer carries large blocks", async () => {
    const size = 4 << 20;
    const buffer = new nt.SharedArrayBuffer(size);
    buffer.write(0, Buffer.alloc(size, 3));
    assert.equal(await run("squareBytes", buffer, 0, size), size);
    assert.ok(buffer.read(0, size).equals(Buffer.alloc(size, 9)));
  });

  test("SharedArrayBuffer elements match on both sides", async () => {
    const buffer = new nt.SharedArrayBuffer(16);
    assert.equal(await run("setElements", buffer), 1 - 5 + 0.5 + 16);
    assert.equal(buffer.getUint8(0), 1);
    assert.equal(buffer.getInt32(4), -5);
    assert.equal(buffer.getFloat64(8), 0.5);
  });

  test("out-of-bounds access throws inside the job", async () => {
    const buffer = new nt.SharedArrayBuffer(16);
    for (const offset of [-4, 2, 3.5, 4.5, 16, 2 ** 40, NaN]) {
      await assert.rejects(run("getElement", buffer, offset), /out of bounds or not a multiple of 4/);
    }
    assert.equal(await run("getElement", buffer, 12), 0);
    await assert.rejects(run("overflowWrite", buffer), /write out of bounds/);
  });

  test("SharedString keeps unicode intact", async () => {
    const text = new nt.SharedString("ü");
    const length = await run("appendText", text, 3);
    assert.equal(text.get(), "üé🚀0é🚀1é🚀2");
    assert.equal(length, text.get().length);
    const empty = new nt.SharedString();
    assert.equal(await run("appendText", empty, 0), 0);
  });
});

describe("views", () => {
  test("jobs and the main thread see each other's writes", async () => {
    const buffer = new nt.SharedArrayBuffer(4 * 1003);
    const view = buffer.int32();
    view.fill(5);
    const handles = Array.from({ length: THREADS }, (_, i) => nt.spawn("bumpStripe", buffer, i, THREADS, 100));
    await nt.join(handles);
    assert.ok(view.every((value) => value === 105));
    assert.equal(buffer.getInt32(4 * 1002), 105);
  });

  test("are kept consistent by a lock", async () => {
    const buffer = new nt.SharedArrayBuffer(4);
    await runMany(THREADS, "incrementViewLocked", new nt.SharedMutex(), buffer, 3_000);
    assert.equal(buffer.int32()[0], THREADS * 3_000);
  });

  test("do not affect ordinary arrays, or free shared memory", async () => {
    const [a, b] = [new nt.SharedArrayBuffer(64), new nt.SharedArrayBuffer(64)];
    assert.deepEqual(await runMany(THREADS, "mixViews", a, b, 2_000), Array(THREADS).fill(1 + 2 + 3 + 100));
    assert.deepEqual([...a.read(0, 3), ...b.read(0, 2)], [1, 3, 0, 2, 0]);
    assert.equal(await run("mixViews", a, a, 1), 2 + 2 + 3 + 100);
  });

  test("support every element type", async () => {
    const buffer = new nt.SharedArrayBuffer(27);
    assert.equal(await run("viewKinds", buffer), -1 + 0.5 + 6000 + 7 + 0.25);
    assert.equal(buffer.uint32()[0], 2 ** 32 - 1);
    assert.equal(buffer.float32()[1], 0.5);
    assert.equal(buffer.float64()[2], 0.25);
    assert.deepEqual([buffer.bytes().length, buffer.int32().length, buffer.float64().length], [27, 6, 3]);
  });

  test("ignore indexes outside them, and may be empty", async () => {
    const buffer = new nt.SharedArrayBuffer(8);
    for (const index of [2, 3, -1, 0.5, 2 ** 20, 2 ** 31, 2 ** 40, -(2 ** 33)]) {
      assert.equal(await run("reachOutsideView", buffer, index), 1, `index ${index}`);
    }
    assert.deepEqual([...buffer.int32()], [0, 0]);
    assert.equal(await run("reachOutsideView", new nt.SharedArrayBuffer(0), 0), 1);
    assert.equal(new nt.SharedArrayBuffer(0).bytes().length, 0);
    assert.equal(new nt.SharedArrayBuffer(3).int32().length, 0);
  });

  test("work next to scriptc's optional runtime parts", async () => {
    assert.equal(await run("usesRegex", new nt.SharedArrayBuffer(9)), 9);
  });

  test("keep the memory alive on the main thread", () => {
    const { status, stdout, stderr } = runIsolated(`
      const views = [];
      for (let i = 0; i < 200; i++) {
        const buffer = new nt.SharedArrayBuffer(100_000);
        buffer.bytes().fill(i);
        views.push(buffer.bytes());
      }
      for (let i = 0; i < 5; i++) gc();
      console.log(views.every((view, i) => view.every((byte) => byte === i)));
      const buffer = new nt.SharedArrayBuffer(8);
      try { structuredClone(buffer.bytes(), { transfer: [buffer.bytes().buffer] }); } catch {}
      buffer.setUint8(0, 9);
      console.log(buffer.bytes()[0]);
    `, { args: ["--expose-gc"] });
    assert.equal(stdout, "true\n9", stderr);
    assert.equal(status, 0);
  });
});

describe("locks", () => {
  const times = 3_000;

  for (const [job, lock] of [["incrementLocked", "SharedMutex"], ["incrementRecursive", "RecursiveMutex"]]) {
    test(`${lock} makes read-modify-write safe`, async () => {
      const counter = new nt.SharedInt();
      await runMany(THREADS, job, new nt[lock](), counter, times);
      assert.equal(counter.get(), THREADS * times);
    });
  }

  test("SpinLock makes read-modify-write safe", async () => {
    const buffer = new nt.SharedArrayBuffer(16);
    await runMany(THREADS, "incrementSpin", new nt.SpinLock(), buffer, times);
    assert.equal(buffer.getFloat64(8), THREADS * times);
  });

  test("RWLock readers never see a half-finished write", async () => {
    const lock = new nt.RWLock();
    const buffer = new nt.SharedArrayBuffer(8);
    const handles = Array.from({ length: THREADS }, (_, i) => nt.spawn("readWrite", lock, buffer, times, i % 2));
    await nt.join(handles);
    assert.deepEqual(handles.map(nt.threadResult), Array(THREADS).fill(0));
    assert.equal(buffer.getInt32(0), (THREADS / 2) * times);
  });

  test("Semaphore limits concurrency", async () => {
    const slots = new nt.Semaphore(2);
    const most = await runMany(THREADS, "limited", slots, new nt.SharedInt(), times);
    assert.ok(Math.max(...most) <= 2, `saw ${most}`);
    assert.equal(slots.count, 2);
  });

  test("locks exclude jobs from the main thread and back", async () => {
    const [mutex, lock, slots] = [new nt.SharedMutex(), new nt.RWLock(), new nt.Semaphore(3)];
    assert.equal(await run("tryLock", mutex, lock, slots), 1 + 2 + 8 + 16 * 2);
    mutex.lock();
    lock.writeLock();
    assert.equal(await run("tryLock", mutex, lock, slots), 8 + 16);
    lock.writeUnlock();
    lock.readLock();
    assert.equal(await run("tryLock", mutex, lock, slots), 2 + 8);
    await assert.rejects(run("unlockForeign", mutex), /not held by this thread/);
    mutex.unlock();
  });

  test("a job can wait for the main thread", async () => {
    const [gate, value] = [new nt.Semaphore(), new nt.SharedInt()];
    const handle = nt.spawn("waitForGate", gate, value);
    value.set(42);
    gate.release();
    await nt.join([handle]);
    assert.equal(nt.threadResult(handle), 42);
  });

  test("locks a job leaves behind are released, even after a throw", async () => {
    const [mutex, lock] = [new nt.SharedMutex(), new nt.RWLock()];
    await assert.rejects(run("throwLocked", mutex, lock), /while locked/);
    assert.equal(mutex.tryLock(), true);
    assert.equal(lock.tryWriteLock(), true);
    mutex.unlock();
    lock.writeUnlock();
    await run("returnLocked", mutex, lock);
    assert.equal(mutex.tryLock(), true);
    assert.equal(lock.tryWriteLock(), true);
  });

  test("locking twice throws instead of deadlocking", async () => {
    const mutex = new nt.SharedMutex();
    await assert.rejects(run("lockTwice", mutex, mutex), /would deadlock/);
    await run("lockTwice", mutex, new nt.SharedMutex());
  });
});

describe("arguments", () => {
  test("must match the job's parameter types", () => {
    const [int, mutex] = [new nt.SharedInt(), new nt.SharedMutex()];
    assert.throws(() => nt.spawn("increment", 5, 1), { name: "TypeError", message: /argument 1 .* must be a SharedInt/ });
    assert.throws(() => nt.spawn("increment", mutex, 1), /must be a SharedInt/);
    assert.throws(() => nt.spawn("increment", {}, 1), /must be a SharedInt/);
    assert.throws(() => nt.spawn("incrementLocked", int, int, 1), /must be a SharedMutex/);
    assert.throws(() => nt.spawn("plain", mutex), { name: "TypeError", message: /must be a number/ });
  });

  test("a SharedInt given to a number parameter is passed by value", async () => {
    assert.equal(await run("plain", new nt.SharedInt(7)), 7);
  });

  test("shared objects outlive their JS wrappers while a job uses them", () => {
    const { status, stdout, stderr } = runIsolated(`
      nt.loadJobs(${JSON.stringify(FIXTURE)});
      const total = new nt.SharedInt();
      const handles = [];
      for (let i = 0; i < 50; i++) handles.push(nt.spawn("incrementLocked", new nt.SharedMutex(), new nt.SharedInt(), 2000));
      handles.push(nt.spawn("increment", total, 1000));
      for (let i = 0; i < 5; i++) gc();
      nt.unloadJobs();
      nt.join(handles).then(() => console.log(total.get()));
    `, { args: ["--expose-gc"] });
    assert.equal(stdout, "1000", stderr);
    assert.equal(status, 0);
  });
});

describe("compiling", () => {
  const compile = (dir, extra) => nt.loadJobs(path.join(dir, "jobs.ts"), extra);

  test("finds shared types through helpers, folders and aliases", async (t) => {
    const dir = tempProject(t, {
      "jobs.ts": `import { type SharedInt as Counter } from 'native-threads'; // "native-threads"
        import { bump } from "./lib/bump.ts";
        export const twice = (counter: Counter): number => { bump(counter); return bump(counter); };
        export function text(): number { return "from 'native-threads'".length; }`,
      "lib/bump.ts": `import type { SharedInt } from "native-threads";
        import { step } from "../step.ts";
        export function bump(counter: SharedInt): number { return counter.add(step); }`,
      "step.ts": "export const step = 21;",
    });
    compile(dir);
    const counter = new nt.SharedInt();
    assert.equal(await run("twice", counter), 42);
    assert.equal(await run("text"), 21);
  });

  test("explains a missing import and unsupported types", (t) => {
    const dir = tempProject(t, { "jobs.ts": "export function a(c: SharedInt): number { return c.get(); }" });
    assert.throws(() => compile(dir), /import type \{ SharedInt \} from "native-threads"/);
    const other = tempProject(t, { "jobs.ts": "export function a(c: string): number { return c.length; }" });
    assert.throws(() => compile(other), /unsupported type 'string' \(use 'number' or a shared type/);
  });

  test("reports compile errors against the original file", (t) => {
    const dir = tempProject(t, {
      "jobs.ts": `import type { SharedInt } from "native-threads";\n\nexport function a(c: SharedInt): number { return c.nope(); }`,
    });
    assert.throws(() => compile(dir), (error) => {
      assert.match(error.message, /jobs\.ts/);
      assert.match(error.message, /nope/);
      assert.doesNotMatch(error.message, /build-/);
      return true;
    });
  });

  test("shared objects cannot be created inside a job", (t) => {
    const dir = tempProject(t, {
      "jobs.ts": `import { SharedInt } from "native-threads";
        export function a(): number { return new SharedInt(5).get(); }`,
    });
    assert.throws(() => compile(dir), (error) => {
      assert.match(error.message, /Constructor of class 'SharedInt' is private/);
      assert.match(error.message, /from "native-threads"/);
      return true;
    });
  });
});
