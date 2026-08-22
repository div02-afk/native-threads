"use strict";

const {
  spawn,
  spawnTs,
  join,
  threadResult,
  getWorkerNames,
  getWorkerInfo,
  SharedInt,
  SharedArrayBuffer,
  SharedString,
  SharedMutex,
  RWLock,
  Semaphore,
  RecursiveMutex,
  SpinLock,
} = require("../build/Release/threaded.node");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function scenario_spawn_join() {
  const counter = new SharedInt(0);
  const buffer = new SharedArrayBuffer(8);
  const text = new SharedString("start");
  const mutex = new SharedMutex();

  const handles = [spawn(counter, mutex), spawn(buffer, mutex), spawn(text, mutex)];
  await join(handles);

  assert(counter.get() === 0, "spawn/join should not mutate SharedInt");
  assert(buffer.read(0, 1)[0] === 0, "spawn/join should not mutate SharedArrayBuffer");
  assert(text.get() === "start", "spawn/join should not mutate SharedString");
}

async function scenario_shared_types() {
  const counter = new SharedInt(10);
  counter.add(5);
  assert(counter.get() === 15, "SharedInt add/get failed");

  const buffer = new SharedArrayBuffer(4);
  buffer.write(0, new Uint8Array([0xAA, 0xBB]), 2);
  const readBack = buffer.read(0, 2);
  assert(readBack[0] === 0xAA && readBack[1] === 0xBB, "SharedArrayBuffer read/write failed");

  const text = new SharedString("alpha");
  text.set("beta");
  assert(text.get() === "beta", "SharedString get/set failed");
}

async function scenario_primitives() {
  const semaphore = new Semaphore(1);
  assert(semaphore.tryAcquire() === true, "Semaphore first acquire failed");
  assert(semaphore.tryAcquire() === false, "Semaphore should be empty");
  semaphore.release();
  assert(semaphore.count === 1, "Semaphore release/count failed");

  const rw = new RWLock();
  assert(rw.tryReadLock() === true, "RWLock read lock failed");
  assert(rw.tryReadLock() === true, "RWLock shared read lock failed");
  rw.readUnlock();
  rw.readUnlock();
  assert(rw.tryWriteLock() === true, "RWLock write lock failed");
  rw.writeUnlock();

  const rec = new RecursiveMutex();
  assert(rec.tryLock() === true, "RecursiveMutex lock 1 failed");
  assert(rec.tryLock() === true, "RecursiveMutex re-entrant lock 2 failed");
  rec.unlock();
  rec.unlock();

  const spin = new SpinLock();
  assert(spin.tryLock() === true, "SpinLock tryLock failed");
  spin.unlock();
}

async function scenario_spawnTs() {
  const names = getWorkerNames();
  assert(Array.isArray(names), "getWorkerNames should return an array");
  assert(names.includes("fib"), "getWorkerNames should contain fib");
  assert(names.includes("multiply"), "getWorkerNames should contain dynamically resolved multiply");

  const info = getWorkerInfo();
  assert(typeof info === "object" && info !== null, "getWorkerInfo should return an object");
  assert(info.fib && info.fib.arity === 1, "getWorkerInfo fib arity mismatch");
  assert(info.sum && info.sum.arity === 2, "getWorkerInfo sum arity mismatch");
  assert(info.multiply && info.multiply.arity === 2, "getWorkerInfo multiply arity mismatch");

  const fibHandle = spawnTs("fib", 10);
  const sumHandle = spawnTs("sum", 1, 10);
  const multHandle = spawnTs("multiply", 6, 7);

  await join([fibHandle, sumHandle, multHandle]);

  assert(threadResult(fibHandle) === 55, "spawnTs fib result mismatch");
  assert(threadResult(sumHandle) === 55, "spawnTs sum result mismatch");
  assert(threadResult(multHandle) === 42, "spawnTs multiply result mismatch");
}

(async () => {
  console.log("threaded example tests");
  await scenario_spawn_join();
  await scenario_shared_types();
  await scenario_primitives();
  await scenario_spawnTs();
  console.log("all example checks passed");
})().catch((error) => {
  console.error("example test failed:", error);
  process.exitCode = 1;
});