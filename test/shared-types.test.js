"use strict";

const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const nt = require("..");

describe("SharedInt", () => {
  test("gets, sets and adds", () => {
    const value = new nt.SharedInt(100);
    assert.equal(value.add(50), 150);
    assert.equal(value.add(-200), -50);
    value.set(Number.MAX_SAFE_INTEGER);
    assert.equal(value.get(), Number.MAX_SAFE_INTEGER);
    assert.equal(new nt.SharedInt().get(), 0);
    assert.equal(new nt.SharedInt(2.9).get(), 2);
  });

  test("rejects values that are not 64-bit integers", () => {
    const value = new nt.SharedInt(7);
    for (const bad of [NaN, Infinity, 2 ** 63]) assert.throws(() => value.set(bad), RangeError);
    assert.throws(() => value.add("1"), TypeError);
    assert.throws(() => new nt.SharedInt("1"), TypeError);
    assert.equal(value.get(), 7);
  });
});

describe("SharedArrayBuffer", () => {
  test("reads and writes bytes", () => {
    const buffer = new nt.SharedArrayBuffer(64);
    const payload = Buffer.from("shared ⚡");
    assert.equal(buffer.byteLength, 64);
    buffer.write(8, payload);
    assert.deepEqual(buffer.read(8, payload.length), payload);
    buffer.write(0, new Uint8Array([1, 2]));
    assert.deepEqual([...buffer.read(0, 3)], [1, 2, 0]);
  });

  test("clamps reads and bounds-checks writes", () => {
    const buffer = new nt.SharedArrayBuffer(16);
    assert.equal(buffer.read(10, 100).length, 6);
    assert.equal(buffer.read(16, 1).length, 0);
    assert.equal(buffer.read(2 ** 40, 1).length, 0);
    buffer.write(16, Buffer.alloc(0));
    assert.throws(() => buffer.write(10, Buffer.alloc(7)), RangeError);
    assert.throws(() => buffer.write(2 ** 32, Buffer.alloc(1)), RangeError);
    assert.throws(() => buffer.write(-1, Buffer.alloc(1)), RangeError);
    assert.throws(() => buffer.write(0, "text"), TypeError);
    assert.throws(() => new nt.SharedArrayBuffer(-1), RangeError);
    assert.throws(() => new nt.SharedArrayBuffer(2 ** 60), RangeError);
    assert.throws(() => new nt.SharedArrayBuffer(), TypeError);
  });

  test("reads and writes elements", () => {
    const buffer = new nt.SharedArrayBuffer(20);
    buffer.setUint8(1, 258);
    buffer.setInt32(4, 2 ** 31);
    buffer.setFloat64(8, Math.PI);
    assert.equal(buffer.getUint8(1), 2);
    assert.equal(buffer.getInt32(4), -(2 ** 31));
    assert.equal(buffer.getFloat64(8), Math.PI);
    assert.equal(buffer.read(8, 8).readDoubleLE(), Math.PI);
    assert.throws(() => buffer.getFloat64(16), RangeError); // only 4 bytes left
    assert.throws(() => buffer.getInt32(2), RangeError);
    assert.throws(() => buffer.setUint8(20, 0), RangeError);
    assert.throws(() => buffer.setUint8(0), TypeError);
  });
});

test("SharedString stores text", () => {
  const text = new nt.SharedString("init");
  text.set("🚀 unicode");
  assert.equal(text.get(), "🚀 unicode");
  assert.equal(new nt.SharedString().get(), "");
  assert.throws(() => text.set(1), TypeError);
});

describe("locks", () => {
  for (const name of ["SharedMutex", "RecursiveMutex", "SpinLock"]) {
    test(`${name} locks, and refuses to unlock when not held`, () => {
      const lock = new nt[name]();
      assert.throws(() => lock.unlock(), /not held/);
      lock.lock();
      lock.unlock();
      assert.equal(lock.tryLock(), true);
      lock.unlock();
      assert.throws(() => lock.unlock(), /not held/);
    });
  }

  for (const name of ["SharedMutex", "SpinLock"]) {
    test(`${name} throws instead of deadlocking on itself`, () => {
      const lock = new nt[name]();
      lock.lock();
      assert.throws(() => lock.lock(), /would deadlock/);
      lock.unlock();
      assert.equal(lock.tryLock(), true);
    });
  }

  test("RecursiveMutex nests", () => {
    const lock = new nt.RecursiveMutex();
    for (let i = 0; i < 8; i++) assert.equal(lock.tryLock(), true);
    for (let i = 0; i < 8; i++) lock.unlock();
    assert.throws(() => lock.unlock(), /not held/);
  });

  test("SpinLock excludes", () => {
    const lock = new nt.SpinLock();
    lock.lock();
    assert.equal(lock.tryLock(), false);
    lock.unlock();
    assert.equal(lock.tryLock(), true);
  });

  test("RWLock allows many readers or one writer", () => {
    const lock = new nt.RWLock();
    lock.readLock();
    assert.equal(lock.tryReadLock(), true);
    assert.equal(lock.tryWriteLock(), false);
    lock.readUnlock();
    lock.readUnlock();
    assert.throws(() => lock.readUnlock(), /no read lock/);
    lock.writeLock();
    assert.equal(lock.tryReadLock(), false);
    assert.throws(() => lock.readLock(), /would deadlock/);
    lock.writeUnlock();
    assert.throws(() => lock.writeUnlock(), /not held/);
  });
});

test("Semaphore counts permits", () => {
  const semaphore = new nt.Semaphore(2);
  semaphore.acquire();
  assert.equal(semaphore.tryAcquire(), true);
  assert.equal(semaphore.tryAcquire(), false);
  semaphore.release(3);
  semaphore.release();
  assert.equal(semaphore.count, 4);
  assert.equal(new nt.Semaphore().count, 0);
  assert.throws(() => new nt.Semaphore(-1), RangeError);
  assert.throws(() => semaphore.release(0), RangeError);
});

test("the ESM entry and namespaces expose the same API", async () => {
  const esm = await import("../index.mjs");
  assert.equal(esm.default, nt);
  assert.deepEqual(Object.keys(esm).filter((key) => key !== "default").sort(), Object.keys(nt).sort());
  assert.equal(nt.shared.Int, nt.SharedInt);
  assert.equal(nt.sync.Mutex, nt.SharedMutex);
  assert.equal(nt.threads.result, nt.threadResult);
  assert.equal(nt.jobs.load, nt.loadJobs);
});
