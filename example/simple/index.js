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
  SharedMutex,
} = threaded;

async function main() {
  console.log("==================================================");
  console.log("          threaded - Simple Example Demo          ");
  console.log("==================================================");

  // 1. Worker Reflection
  console.log("\n[1] Registered TypeScript Workers:");
  const names = getWorkerNames();
  const info = getWorkerInfo();
  for (const name of names) {
    console.log(`    - ${name} (arity: ${info[name] ? info[name].arity : "?"})`);
  }

  // 2. Running Compiled TypeScript Workers in OS Threads
  console.log("\n[2] Spawning Concurrent Worker Threads:");
  const fibHandle = spawnTs("fib", 12);
  const sumHandle = spawnTs("sum", 1, 100);
  const multHandle = spawnTs("multiply", 7, 8);

  console.log("    Waiting for worker threads to complete...");
  await join([fibHandle, sumHandle, multHandle]);

  console.log(`    ✔ fib(12)        = ${threadResult(fibHandle)}`);
  console.log(`    ✔ sum(1..100)    = ${threadResult(sumHandle)}`);
  console.log(`    ✔ multiply(7, 8) = ${threadResult(multHandle)}`);

  // 3. Shared Memory & Mutex
  console.log("\n[3] Spawning Threads Attached to Shared Memory & Mutex:");
  const counter = new SharedInt(42);
  const mutex = new SharedMutex();

  const h1 = spawn(counter, mutex);
  const h2 = spawn(counter, mutex);
  await join([h1, h2]);

  counter.add(8);
  console.log(`    ✔ SharedInt final value: ${counter.get()}`);

  console.log("\n==================================================");
  console.log("Simple demo completed successfully!");
  console.log("==================================================");
}

main().catch((err) => {
  console.error("Error in simple example:", err);
  process.exitCode = 1;
});
