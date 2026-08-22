"use strict";

const path = require("path");

// Load threaded native addon
let threaded;
try {
  threaded = require("../../index.js");
} catch {
  threaded = require("../../build/Release/threaded.node");
}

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
} = threaded;

async function demoWorkerPool() {
  console.log("\n--- [1] Parallel Worker Pool (Primes, Monte Carlo Pi, Mandelbrot) ---");

  const startTime = process.hrtime.bigint();

  // Spawning 8 parallel compute workers
  const handles = [
    spawnTs("countPrimes", 1, 500000),
    spawnTs("countPrimes", 500001, 1000000),
    spawnTs("monteCarloPi", 10000000, 12345),
    spawnTs("monteCarloPi", 10000000, 67890),
    spawnTs("mandelbrotRegion", -2.0, 1.0, -1.5, 0.0, 400, 200, 500),
    spawnTs("mandelbrotRegion", -2.0, 1.0, 0.0, 1.5, 400, 200, 500),
    spawnTs("nBodySimulation", 1000, 50, 42),
    spawnTs("matrixMultiplyTrace", 100, 99),
  ];

  console.log(`    Launched 8 concurrent OS threads...`);
  await join(handles);

  const elapsedMs = Number(process.hrtime.bigint() - startTime) / 1e6;

  const primes = threadResult(handles[0]) + threadResult(handles[1]);
  const piAvg = (threadResult(handles[2]) + threadResult(handles[3])) / 2;
  const mandelIters = threadResult(handles[4]) + threadResult(handles[5]);
  const nbodyEnergy = threadResult(handles[6]);
  const matrixTrace = threadResult(handles[7]);

  console.log(`    ✔ Prime Count [1..1M]:       ${primes.toLocaleString()}`);
  console.log(`    ✔ Monte Carlo Pi:            ${piAvg.toFixed(6)} (Math.PI: ${Math.PI.toFixed(6)})`);
  console.log(`    ✔ Mandelbrot Escape Iters:   ${mandelIters.toLocaleString()}`);
  console.log(`    ✔ N-Body Physics Energy:     ${nbodyEnergy.toFixed(4)}`);
  console.log(`    ✔ Matrix Multiply Trace:     ${matrixTrace.toLocaleString()}`);
  console.log(`    Total Pool Execution Time:   \x1b[1m${(elapsedMs / 1000).toFixed(3)}s\x1b[0m`);
}

async function demoSharedMemory() {
  console.log("\n--- [2] Thread-Safe Shared Memory Data Structures ---");

  // SharedInt
  const counter = new SharedInt(100);
  counter.add(25);
  console.log(`    ✔ SharedInt initial: 100 + 25 = ${counter.get()}`);

  // SharedArrayBuffer
  const sab = new SharedArrayBuffer(1024);
  const msg = Buffer.from("Threaded Shared Memory High-Speed Payload 🚀");
  sab.write(0, msg);
  const readBack = sab.read(0, msg.length);
  console.log(`    ✔ SharedArrayBuffer payload: "${readBack.toString("utf8")}"`);

  // SharedString
  const sharedStr = new SharedString("initial_state");
  sharedStr.set("state_updated_by_controller");
  console.log(`    ✔ SharedString value: "${sharedStr.get()}"`);

  // Spawning threads attached to shared memory instances
  const mutex = new SharedMutex();
  const h1 = spawn(counter, mutex);
  const h2 = spawn(sab, mutex);
  const h3 = spawn(sharedStr, mutex);
  await join([h1, h2, h3]);
  console.log(`    ✔ Attached worker threads joined successfully`);
}

async function demoSynchronization() {
  console.log("\n--- [3] High-Performance Synchronization Primitives ---");

  // RWLock: Shared Readers / Exclusive Writer
  const rwLock = new RWLock();
  rwLock.readLock();
  console.log(`    ✔ RWLock acquired read lock (shared)`);
  rwLock.readUnlock();
  rwLock.writeLock();
  console.log(`    ✔ RWLock acquired write lock (exclusive)`);
  rwLock.writeUnlock();

  // Semaphore: Counting Resource Pool
  const sem = new Semaphore(3);
  console.log(`    ✔ Semaphore initial permits: ${sem.count}`);
  sem.acquire();
  sem.acquire();
  console.log(`    ✔ Semaphore permits after 2 acquires: ${sem.count}`);
  sem.release(2);
  console.log(`    ✔ Semaphore permits after release(2): ${sem.count}`);

  // RecursiveMutex: Re-entrant acquisition
  const recMutex = new RecursiveMutex();
  recMutex.lock();
  recMutex.lock(); // Nested lock from same thread
  console.log(`    ✔ RecursiveMutex acquired nested re-entrant lock`);
  recMutex.unlock();
  recMutex.unlock();

  // SpinLock: Busy-wait atomic lock
  const spinLock = new SpinLock();
  spinLock.lock();
  console.log(`    ✔ SpinLock locked`);
  spinLock.unlock();
  console.log(`    ✔ SpinLock unlocked`);
}

async function main() {
  console.log("=================================================================");
  console.log("             threaded - Complex Example Showcase                ");
  console.log("=================================================================");

  const names = getWorkerNames();
  console.log(`Discovered ${names.length} registered native worker functions:`);
  console.log(`[ ${names.join(", ")} ]`);

  await demoWorkerPool();
  await demoSharedMemory();
  await demoSynchronization();

  console.log("\n=================================================================");
  console.log("Complex example pipeline finished successfully!");
  console.log("=================================================================\n");
}

main().catch((err) => {
  console.error("Error in complex example:", err);
  process.exitCode = 1;
});
