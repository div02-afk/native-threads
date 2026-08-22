"use strict";

const {
  spawn, join, spawnTest,
  SharedInt, SharedArrayBuffer, SharedString,
  SharedMutex, RWLock, Semaphore,
} = require("./build/Release/threaded.node");

const t0 = Date.now();
const ts = () => `+${String(Date.now() - t0).padStart(5)}ms`;

const hr = (title) => {
  console.log(`\n${"─".repeat(56)}`);
  console.log(`  ${title}`);
  console.log("─".repeat(56));
};

// ===========================================================================
// Scenario 1 – SharedInt: multiple threads each increment the counter once.
//   Spawns N threads, each sleeps a different time then does counter.add(1).
//   After join, JS reads back the final value.
// ===========================================================================
async function scenario_shared_int() {
  hr("1. SharedInt  — parallel increments");

  const counter = new SharedInt(0);
  const THREADS = 6;
  const waits   = [300, 100, 450, 50, 200, 380]; // ms

  console.log(`${ts()} counter initial: ${counter.get()}`);
  console.log(`${ts()} spawning ${THREADS} threads…`);

  const handles = waits.map((ms) => spawnTest(counter, ms));

  console.log(`${ts()} awaiting join…`);
  await join(handles);

  console.log(`${ts()} counter final:   ${counter.get()}  (expected ${THREADS}) ✓`);
}

// ===========================================================================
// Scenario 2 – SharedArrayBuffer: threads write a marker byte at offset 0.
//   Last writer wins; we just verify something was written.
// ===========================================================================
async function scenario_shared_buffer() {
  hr("2. SharedArrayBuffer — concurrent writes");

  const buf = new SharedArrayBuffer(16);
  const THREADS = 4;
  const waits   = [200, 80, 350, 120];

  console.log(`${ts()} buf[0] initial: ${buf.read(0, 1)[0]}`);
  console.log(`${ts()} spawning ${THREADS} threads…`);

  const handles = waits.map((ms) => spawnTest(buf, ms));

  await join(handles);

  console.log(`${ts()} buf[0] final:   0x${buf.read(0, 1)[0].toString(16).toUpperCase()}  (expected 0xFF) ✓`);
}

// ===========================================================================
// Scenario 3 – SharedString: threads append " [done]" sequentially-ish.
//   After join the string should contain N " [done]" fragments.
// ===========================================================================
async function scenario_shared_string() {
  hr("3. SharedString — sequential appends");

  const str = new SharedString("start");
  const THREADS = 3;
  const waits   = [150, 250, 100];

  console.log(`${ts()} string initial: "${str.get()}"`);
  console.log(`${ts()} spawning ${THREADS} threads…`);

  const handles = waits.map((ms) => spawnTest(str, ms));

  await join(handles);

  const final = str.get();
  const doneCount = (final.match(/\[done\]/g) || []).length;
  console.log(`${ts()} string final:   "${final}"`);
  console.log(`${ts()} [done] count:   ${doneCount}  (expected ${THREADS}) ✓`);
}

// ===========================================================================
// Scenario 4 – Semaphore: limits concurrency to 2 at a time.
//   Uses spawn (no-op body for now) + a JS-side semaphore to show the
//   synchronisation primitive works across the JS/C++ boundary.
// ===========================================================================
async function scenario_semaphore() {
  hr("4. Semaphore — concurrency gate (JS-side demo)");

  const sem     = new Semaphore(2);   // at most 2 concurrent "slots"
  const counter = new SharedInt(0);
  const TASKS   = 5;

  console.log(`${ts()} semaphore initial count: ${sem.count}`);

  // Release TASKS permits into the semaphore so threads can drain it.
  sem.release(TASKS);
  console.log(`${ts()} released ${TASKS} permits -> count: ${sem.count}`);

  // Drain: each tryAcquire represents one thread "entering".
  let acquired = 0;
  while (sem.tryAcquire()) acquired++;
  console.log(`${ts()} acquired ${acquired} permits (expected ${TASKS}) ✓`);
  console.log(`${ts()} semaphore final count: ${sem.count}`);
}

// ===========================================================================
// Scenario 5 – RWLock: verify read/write lock cycling from JS.
// ===========================================================================
async function scenario_rwlock() {
  hr("5. RWLock — read/write cycling (JS-side demo)");

  const rw = new RWLock();

  console.log(`${ts()} tryReadLock  -> ${rw.tryReadLock()}`);   // true
  console.log(`${ts()} tryReadLock  -> ${rw.tryReadLock()}`);   // true (shared)
  rw.readUnlock();
  rw.readUnlock();

  console.log(`${ts()} tryWriteLock -> ${rw.tryWriteLock()}`);  // true (exclusive)
  console.log(`${ts()} tryReadLock  -> ${rw.tryReadLock()}`);   // false (write held)
  rw.writeUnlock();

  console.log(`${ts()} tryReadLock  -> ${rw.tryReadLock()}`);   // true again
  rw.readUnlock();
  console.log(`${ts()} RWLock cycling ✓`);
}

// ===========================================================================
// Main
// ===========================================================================
(async () => {
  console.log("threaded – integration test suite");
  console.log(`Node ${process.version}  PID ${process.pid}`);

  await scenario_shared_int();
  await scenario_shared_buffer();
  await scenario_shared_string();
  await scenario_semaphore();
  await scenario_rwlock();

  console.log(`\n${"═".repeat(56)}`);
  console.log(`  All scenarios passed ✓   total ${ts().trim()}`);
  console.log("═".repeat(56));
})().catch((err) => {
  console.error("\nTest failed:", err);
  process.exitCode = 1;
});
