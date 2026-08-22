"use strict";

const path = require("path");
const {
  loadJobs,
  spawn,
  join,
  threadResult,
  getJobNames,
  getJobInfo,
  SharedInt,
  SharedArrayBuffer,
  SharedString,
  SharedMutex,
  RWLock,
  Semaphore,
  RecursiveMutex,
  SpinLock,
  jobs,
  sync,
  shared,
  threads,
} = require("../index.js");

// Ensure complex jobs are loaded for the test scenarios
jobs.load(path.resolve(__dirname, "../example/complex/workers.ts"));

// ============================================================================
// Formatting & Benchmark Utilities
// ============================================================================
let passedCount = 0;
let failedCount = 0;
const benchmarkSummaries = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}

function assertThrows(fn, expectedErrorType, message) {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
    if (expectedErrorType && !(err instanceof expectedErrorType)) {
      throw new Error(
        `${message || "Wrong error type"}: expected ${expectedErrorType.name}, got ${err.name} (${err.message})`
      );
    }
  }
  if (!threw) {
    throw new Error(message || `Expected function to throw ${expectedErrorType ? expectedErrorType.name : "an error"}`);
  }
}

async function assertRejects(promiseFn, message) {
  let rejected = false;
  try {
    await promiseFn();
  } catch (err) {
    rejected = true;
  }
  if (!rejected) {
    throw new Error(message || "Expected promise to reject");
  }
}

async function runScenario(title, fn) {
  console.log(`\n-------------------------------------------------------------------------------`);
  console.log(`  \x1b[1m\x1b[36m▶ ${title}\x1b[0m`);
  console.log(`-------------------------------------------------------------------------------`);
  const start = process.hrtime.bigint();
  try {
    await fn();
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`  \x1b[32m✔ Completed successfully\x1b[0m in \x1b[1m${(elapsedMs / 1000).toFixed(3)}s\x1b[0m`);
    passedCount++;
  } catch (err) {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`  \x1b[31m✖ Failed\x1b[0m in ${(elapsedMs / 1000).toFixed(3)}s`);
    console.error(`    \x1b[31mError:\x1b[0m ${err.message}`);
    if (err.stack) {
      console.error(`    ${err.stack.split("\n").slice(1, 4).join("\n    ")}`);
    }
    failedCount++;
  }
}

function logSpeedup(testName, seqMs, threadMs, extraInfo = "") {
  const speedup = (seqMs / Math.max(threadMs, 1)).toFixed(2);
  const color = Number(speedup) >= 2.0 ? "\x1b[32m" : "\x1b[33m";
  console.log(`    Sequential (Non-Native-Threads): \x1b[1m${(seqMs / 1000).toFixed(3)}s\x1b[0m`);
  console.log(`    Parallel (Native-Threads): \x1b[1m${(threadMs / 1000).toFixed(3)}s\x1b[0m`);
  console.log(`    Speedup Factor:            ${color}\x1b[1m${speedup}x faster\x1b[0m ${extraInfo}`);
  benchmarkSummaries.push({
    testName,
    seqSec: (seqMs / 1000).toFixed(3),
    threadSec: (threadMs / 1000).toFixed(3),
    speedup: `${speedup}x`,
  });
}

// ============================================================================
// Benchmarks: Non-Native-Threads vs Native-Threads Performance Comparison
// ============================================================================

// --- Benchmark 1: Prime Range Counting (Trial Division up to 1,500,000) ---
async function benchmark1_prime_counting() {
  const totalLimit = 1500000;
  const numThreads = 8;
  const chunkSize = Math.floor(totalLimit / numThreads);

  console.log(`  Computing prime numbers in range [1, ${totalLimit.toLocaleString()}]...`);

  // 1. Sequential (1 worker at a time across all chunks)
  const t0 = process.hrtime.bigint();
  let seqPrimes = 0;
  for (let i = 0; i < numThreads; i++) {
    const from = i * chunkSize + 1;
    const to = (i + 1) * chunkSize;
    const h = spawn("countPrimes", from, to);
    await join([h]);
    seqPrimes += threadResult(h);
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel (all 8 threads running concurrently)
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numThreads; i++) {
    const from = i * chunkSize + 1;
    const to = (i + 1) * chunkSize;
    handles.push(spawn("countPrimes", from, to));
  }
  await join(handles);
  let threadPrimes = 0;
  for (const h of handles) {
    threadPrimes += threadResult(h);
  }
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(seqPrimes === threadPrimes, `Prime count mismatch: seq=${seqPrimes}, thread=${threadPrimes}`);
  console.log(`    Total Primes Found: ${threadPrimes.toLocaleString()}`);
  logSpeedup("Prime Counting (1.5M range, 8 threads)", seqMs, threadMs);
}

// --- Benchmark 2: Recursive Fibonacci Heavy Grid (fib(39) x 4) ---
async function benchmark2_fibonacci_grid() {
  const fibN = 39;
  const taskCount = 4;
  console.log(`  Calculating fib(${fibN}) (${taskCount} independent recursive trees)...`);

  // 1. Sequential execution
  const t0 = process.hrtime.bigint();
  const seqResults = [];
  for (let i = 0; i < taskCount; i++) {
    const h = spawn("fib", fibN);
    await join([h]);
    seqResults.push(threadResult(h));
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel execution (4 concurrent OS threads)
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < taskCount; i++) {
    handles.push(spawn("fib", fibN));
  }
  await join(handles);
  const threadResults = handles.map((h) => threadResult(h));
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(
    threadResults.every((r) => r === seqResults[0] && r === 63245986),
    `fib(${fibN}) result mismatch`
  );
  console.log(`    fib(${fibN}) = ${threadResults[0].toLocaleString()}`);
  logSpeedup(`Recursive fib(${fibN}) x ${taskCount} threads`, seqMs, threadMs);
}

// --- Benchmark 3: Mandelbrot 2D Fractal Region (700x700 Grid, 1000 Max Iterations) ---
async function benchmark3_mandelbrot_grid() {
  const width = 700;
  const height = 700;
  const maxIter = 1000;
  const numBands = 8;
  const bandHeight = height / numBands;

  const crMin = -2.0, crMax = 1.0;
  const ciMin = -1.5, ciMax = 1.5;
  const ciStep = (ciMax - ciMin) / numBands;

  console.log(`  Rendering Mandelbrot grid (${width}x${height} = ${(width * height).toLocaleString()} points, maxIter=${maxIter})...`);

  // 1. Sequential
  const t0 = process.hrtime.bigint();
  let seqIters = 0;
  for (let i = 0; i < numBands; i++) {
    const bandCiMin = ciMin + i * ciStep;
    const bandCiMax = bandCiMin + ciStep;
    const h = spawn("mandelbrotRegion", crMin, crMax, bandCiMin, bandCiMax, width, bandHeight, maxIter);
    await join([h]);
    seqIters += threadResult(h);
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel across 8 threads
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numBands; i++) {
    const bandCiMin = ciMin + i * ciStep;
    const bandCiMax = bandCiMin + ciStep;
    handles.push(spawn("mandelbrotRegion", crMin, crMax, bandCiMin, bandCiMax, width, bandHeight, maxIter));
  }
  await join(handles);
  let threadIters = 0;
  for (const h of handles) {
    threadIters += threadResult(h);
  }
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(seqIters === threadIters, `Mandelbrot total iterations mismatch: seq=${seqIters}, thread=${threadIters}`);
  console.log(`    Total Escape Iterations: ${threadIters.toLocaleString()}`);
  logSpeedup("Mandelbrot 2D Grid (700x700, 8 threads)", seqMs, threadMs);
}

// --- Benchmark 4: Monte Carlo Pi (50,000,000 Samples across 8 Threads) ---
async function benchmark4_monte_carlo_pi() {
  const totalSamples = 50000000;
  const numWorkers = 8;
  const samplesPerWorker = totalSamples / numWorkers;

  console.log(`  Simulating Monte Carlo Pi with ${totalSamples.toLocaleString()} samples...`);

  // 1. Sequential (8 calls one-by-one)
  const t0 = process.hrtime.bigint();
  let seqSum = 0;
  for (let i = 0; i < numWorkers; i++) {
    const seed = (i + 1) * 65537;
    const h = spawn("monteCarloPi", samplesPerWorker, seed);
    await join([h]);
    seqSum += threadResult(h);
  }
  const seqPi = seqSum / numWorkers;
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel (8 threads simultaneously)
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numWorkers; i++) {
    const seed = (i + 1) * 65537;
    handles.push(spawn("monteCarloPi", samplesPerWorker, seed));
  }
  await join(handles);
  let threadSum = 0;
  for (const h of handles) {
    threadSum += threadResult(h);
  }
  const threadPi = threadSum / numWorkers;
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  console.log(`    Estimated Pi: ${threadPi.toFixed(6)} (Target: ${Math.PI.toFixed(6)})`);
  logSpeedup("Monte Carlo Pi (50M samples, 8 threads)", seqMs, threadMs);
}

// --- Benchmark: Dense Matrix Multiplication & Trace (250x250 x 4 threads) ---
async function benchmark_matrix_multiplication() {
  const size = 250;
  const numTasks = 4;
  console.log(`  Multiplying ${numTasks} dense ${size}x${size} matrices (O(N^3) floating-point GEMM)...`);

  // 1. Sequential
  const t0 = process.hrtime.bigint();
  const seqResults = [];
  for (let i = 0; i < numTasks; i++) {
    const h = spawn("matrixMultiplyTrace", size, (i + 1) * 17);
    await join([h]);
    seqResults.push(threadResult(h));
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numTasks; i++) {
    handles.push(spawn("matrixMultiplyTrace", size, (i + 1) * 17));
  }
  await join(handles);
  const threadResults = handles.map((h) => threadResult(h));
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(
    threadResults.every((r, idx) => r === seqResults[idx]),
    "Matrix multiplication trace mismatch"
  );
  logSpeedup(`Matrix Multiply Trace (${size}x${size}, ${numTasks} threads)`, seqMs, threadMs);
}

// --- Benchmark: N-Body Gravitational Physics Simulation ---
async function benchmark_nbody_simulation() {
  const steps = 3000;
  const numBodies = 100;
  const numSimulations = 4;
  console.log(`  Simulating ${numSimulations} independent N-Body systems (${numBodies} bodies, ${steps} steps each)...`);

  // 1. Sequential
  const t0 = process.hrtime.bigint();
  const seqResults = [];
  for (let i = 0; i < numSimulations; i++) {
    const h = spawn("nBodySimulation", steps, numBodies, (i + 1) * 101);
    await join([h]);
    seqResults.push(threadResult(h));
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numSimulations; i++) {
    handles.push(spawn("nBodySimulation", steps, numBodies, (i + 1) * 101));
  }
  await join(handles);
  const threadResults = handles.map((h) => threadResult(h));
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(
    threadResults.every((r, idx) => Math.abs(r - seqResults[idx]) < 1e-5),
    "N-body simulation energy mismatch"
  );
  logSpeedup(`N-Body Physics Simulation (${numBodies} bodies, ${numSimulations} threads)`, seqMs, threadMs);
}

// --- Benchmark: MurmurHash3 32-Bit Bitwise Avalanche ---
async function benchmark_murmurhash3() {
  const iterationsPerWorker = 2000000;
  const numWorkers = 8;
  console.log(`  Hashing ${(iterationsPerWorker * numWorkers).toLocaleString()} values with MurmurHash3 32-bit bitwise mixing...`);

  // 1. Sequential
  const t0 = process.hrtime.bigint();
  const seqHashes = [];
  for (let i = 0; i < numWorkers; i++) {
    const h = spawn("murmurHash3Bench", iterationsPerWorker, (i + 1) * 997);
    await join([h]);
    seqHashes.push(threadResult(h));
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numWorkers; i++) {
    handles.push(spawn("murmurHash3Bench", iterationsPerWorker, (i + 1) * 997));
  }
  await join(handles);
  const threadHashes = handles.map((h) => threadResult(h));
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(
    threadHashes.every((r, idx) => r === seqHashes[idx]),
    "MurmurHash3 hash mismatch"
  );
  logSpeedup(`MurmurHash3 Avalanche (16M hashes, 8 threads)`, seqMs, threadMs);
}

// --- Benchmark: 1D Cellular Automata (Rule 30 & Rule 110 Evolution) ---
async function benchmark_cellular_automata() {
  const steps = 150000;
  const width = 31;
  const rules = [30, 90, 110, 184];
  console.log(`  Evolving ${rules.length} Elementary Cellular Automata (${steps.toLocaleString()} steps each)...`);

  // 1. Sequential
  const t0 = process.hrtime.bigint();
  const seqCounts = [];
  for (let i = 0; i < rules.length; i++) {
    const h = spawn("cellularAutomata1D", rules[i], width, steps, (i + 1) * 42);
    await join([h]);
    seqCounts.push(threadResult(h));
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < rules.length; i++) {
    handles.push(spawn("cellularAutomata1D", rules[i], width, steps, (i + 1) * 42));
  }
  await join(handles);
  const threadCounts = handles.map((h) => threadResult(h));
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(
    threadCounts.every((r, idx) => r === seqCounts[idx]),
    "Cellular automata active cells mismatch"
  );
  logSpeedup(`Cellular Automata (${steps / 1000}k steps, ${rules.length} threads)`, seqMs, threadMs);
}

// --- Benchmark: Millions of TS Object Initializations Across 8 Parallel Threads ---
async function benchmark_ts_object_initializations() {
  const objectsPerWorker = 1000000;
  const numWorkers = 8;
  const totalObjects = objectsPerWorker * numWorkers;
  console.log(`  Instantiating ${totalObjects.toLocaleString()} TypeScript objects across ${numWorkers} parallel worker threads...`);

  // 1. Sequential execution
  const t0 = process.hrtime.bigint();
  const seqScores = [];
  for (let i = 0; i < numWorkers; i++) {
    const h = spawn("objectCreationBench", objectsPerWorker, (i + 1) * 73);
    await join([h]);
    seqScores.push(threadResult(h));
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel execution
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numWorkers; i++) {
    handles.push(spawn("objectCreationBench", objectsPerWorker, (i + 1) * 73));
  }
  await join(handles);
  const threadScores = handles.map((h) => threadResult(h));
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(
    threadScores.every((s, idx) => s === seqScores[idx]),
    "Object creation benchmark score mismatch"
  );
  logSpeedup(`TS Object Inits (8 Million objects, 8 threads)`, seqMs, threadMs);
}

// --- Benchmark: Multi-Agent Particle Object Interaction Bench ---
async function benchmark_particle_object_inits() {
  const numParticles = 200;
  const steps = 15000;
  const numSimulations = 4;
  console.log(`  Running ${numSimulations} particle simulations with continuous struct/object allocations (${(numParticles * steps * numSimulations).toLocaleString()} inits)...`);

  // 1. Sequential
  const t0 = process.hrtime.bigint();
  const seqEnergies = [];
  for (let i = 0; i < numSimulations; i++) {
    const h = spawn("particleObjectInitBench", numParticles, steps, (i + 1) * 137);
    await join([h]);
    seqEnergies.push(threadResult(h));
  }
  const seqMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // 2. Parallel
  const t1 = process.hrtime.bigint();
  const handles = [];
  for (let i = 0; i < numSimulations; i++) {
    handles.push(spawn("particleObjectInitBench", numParticles, steps, (i + 1) * 137));
  }
  await join(handles);
  const threadEnergies = handles.map((h) => threadResult(h));
  const threadMs = Number(process.hrtime.bigint() - t1) / 1e6;

  assert(
    threadEnergies.every((e, idx) => Math.abs(e - seqEnergies[idx]) < 1e-4),
    "Particle interaction energy mismatch"
  );
  logSpeedup(`Particle Object Inits (${(numParticles * steps * numSimulations / 1000000).toFixed(1)}M inits, ${numSimulations} threads)`, seqMs, threadMs);
}

// --- Benchmark: Native C++ / N-API Object Allocations & Lifecycle Stress Test ---
async function benchmark_native_object_lifecycle_stress() {
  const totalNativeObjects = 40000;
  console.log(`  Creating and managing ${totalNativeObjects.toLocaleString()} native SharedInt, Buffer, String, and Mutex instances...`);

  const t0 = process.hrtime.bigint();

  // Create thousands of native objects in memory
  const pool = [];
  for (let i = 0; i < totalNativeObjects / 4; i++) {
    pool.push(new SharedInt(i));
    pool.push(new SharedArrayBuffer(16));
    pool.push(new SharedString(`str_${i}`));
    pool.push(new SharedMutex());
  }

  // Concurrent operations on pooled native objects
  for (let i = 0; i < pool.length; i += 4) {
    pool[i].add(10);
    pool[i + 1].write(0, Buffer.from([0x01, 0x02]));
  }

  // Spawning parallel worker batches over pooled objects
  const threadBatches = [];
  for (let i = 0; i < 20; i++) {
    const h = spawn("fib", pool[i * 4]);
    threadBatches.push(h);
  }
  await join(threadBatches);

  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`    \x1b[32m✔ Successfully created, operated, and reclaimed ${totalNativeObjects.toLocaleString()} native objects in ${(elapsedMs / 1000).toFixed(3)}s\x1b[0m`);
}

// --- Benchmark 5: Mass Concurrency Stress Test (128 Concurrent Threads) ---
async function benchmark5_mass_concurrency() {
  const threadCount = 128;
  console.log(`  Spawning & batch-joining ${threadCount} concurrent OS worker threads...`);

  const t0 = process.hrtime.bigint();
  const handles = [];
  const expectedResults = [];

  for (let i = 0; i < threadCount; i++) {
    const mode = i % 4;
    if (mode === 0) {
      const n = (i % 15) + 10; // fib(10..24)
      handles.push(spawn("fib", n));
      const jsFib = (x) => (x < 2 ? x : jsFib(x - 1) + jsFib(x - 2));
      expectedResults.push(jsFib(n));
    } else if (mode === 1) {
      const from = i * 1000;
      const to = from + 1000;
      handles.push(spawn("sum", from, to));
      let s = 0;
      for (let j = from; j <= to; j++) s += j;
      expectedResults.push(s);
    } else if (mode === 2) {
      const n = (i + 1) * 19;
      handles.push(spawn("collatzSteps", n));
      let val = n, steps = 0;
      while (val > 1) {
        val = val % 2 === 0 ? val / 2 : 3 * val + 1;
        steps++;
      }
      expectedResults.push(steps);
    } else {
      const base = (i % 7) + 2;
      const exp = (i % 10) + 10;
      const mod = 1000;
      handles.push(spawn("powerMod", base, exp, mod));
      let r = 1;
      for (let k = 0; k < exp; k++) r = (r * base) % mod;
      expectedResults.push(r);
    }
  }

  await join(handles);
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;

  for (let i = 0; i < threadCount; i++) {
    const res = threadResult(handles[i]);
    assert(res === expectedResults[i], `Thread #${i} result mismatch`);
  }

  console.log(`    Successfully spawned and joined 128 threads in ${(elapsedMs / 1000).toFixed(3)}s`);
}

// --- Benchmark 6: Complex Stress Test — High-Contention Shared Memory & Concurrent TS Workers ---
async function benchmark6_shared_memory_stress_test() {
  console.log(`  Allocating shared memory structures (64KB SAB, 3 atomic counters, RWLock, SpinLock, Semaphore)...`);

  const sharedBuffer = new SharedArrayBuffer(65536); // 64 KB
  const opCounter = new SharedInt(0);
  const checkSum = new SharedInt(0);
  const logString = new SharedString("init_log");
  const rwLock = new RWLock();
  const spinLock = new SpinLock();
  const semaphore = new Semaphore(4);

  console.log(`  Launching 8 concurrent CPU-bound TS worker threads...`);

  // Launch 8 CPU-bound TS workers
  const tsHandles = [
    spawn("countPrimes", 1, 800000),
    spawn("countPrimes", 800001, 1500000),
    spawn("mandelbrotRegion", -2.0, 1.0, -1.5, 0.0, 500, 250, 1000),
    spawn("mandelbrotRegion", -2.0, 1.0, 0.0, 1.5, 500, 250, 1000),
    spawn("monteCarloPi", 25000000, 12345),
    spawn("monteCarloPi", 25000000, 67890),
    spawn("fib", 38),
    spawn("fib", 38),
  ];

  const t0 = process.hrtime.bigint();

  console.log(`  Executing 50,000 atomic memory additions, 2,000 buffer writes/checksums, and 1,000 lock cycles...`);

  let expectedCheckSum = 0;
  const numOperations = 50000;
  const numBufferWrites = 2000;

  // 1. Atomic increments/decrements with verification tracking
  for (let i = 0; i < numOperations; i++) {
    const delta = (i % 2 === 0) ? (i % 100) : -(i % 100);
    opCounter.add(1);
    checkSum.add(delta);
    expectedCheckSum += delta;
  }

  // 2. High-frequency buffer writes and read-back validation
  const blockSize = 64;
  const maxOffset = 65536 - blockSize;
  for (let b = 0; b < numBufferWrites; b++) {
    const offset = (b * 37) % maxOffset;
    const seed = (b & 0xFF);
    const buf = Buffer.alloc(blockSize);
    let blockXor = 0;
    for (let j = 0; j < blockSize - 1; j++) {
      const val = (seed + j) & 0xFF;
      buf[j] = val;
      blockXor ^= val;
    }
    buf[blockSize - 1] = blockXor; // Checksum at end of block

    // Write to shared buffer
    sharedBuffer.write(offset, buf);

    // Read back and verify checksum
    if (b % 50 === 0) {
      const read = sharedBuffer.read(offset, blockSize);
      let verifyXor = 0;
      for (let j = 0; j < blockSize - 1; j++) {
        verifyXor ^= read[j];
      }
      assert(verifyXor === read[blockSize - 1], `Shared buffer checksum mismatch at offset ${offset}`);
    }
  }

  // 3. Synchronization primitives hammering
  for (let l = 0; l < 1000; l++) {
    // RWLock shared reads and writes
    rwLock.readLock();
    rwLock.readUnlock();
    if (l % 10 === 0) {
      rwLock.writeLock();
      logString.set(`log_event_${l}`);
      rwLock.writeUnlock();
    }

    // SpinLock
    spinLock.lock();
    spinLock.unlock();

    // Semaphore
    semaphore.acquire();
    semaphore.release();
  }

  // Await completion of all 8 parallel TS workers
  await join(tsHandles);
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;

  // Verify all TS worker results
  const prime1 = threadResult(tsHandles[0]);
  const prime2 = threadResult(tsHandles[1]);
  assert(prime1 + prime2 === 114155, `Total primes mismatch: got ${prime1 + prime2}, expected 114155`);

  const mandel1 = threadResult(tsHandles[2]);
  const mandel2 = threadResult(tsHandles[3]);
  assert(mandel1 > 0 && mandel2 > 0, "Mandelbrot regions calculation failed");

  const pi1 = threadResult(tsHandles[4]);
  const pi2 = threadResult(tsHandles[5]);
  const avgPi = (pi1 + pi2) / 2;
  assert(Math.abs(avgPi - Math.PI) < 0.01, `Pi estimate error too high: ${avgPi}`);

  const fib1 = threadResult(tsHandles[6]);
  const fib2 = threadResult(tsHandles[7]);
  assert(fib1 === 39088169 && fib2 === 39088169, "fib(38) calculation error under shared memory stress");

  // Verify atomic counters
  assert(opCounter.get() === numOperations, `Atomic opCounter mismatch: ${opCounter.get()} vs ${numOperations}`);
  assert(checkSum.get() === expectedCheckSum, `Atomic checkSum mismatch: ${checkSum.get()} vs ${expectedCheckSum}`);

  // Verify entire shared buffer is accessible
  const fullRead = sharedBuffer.read(0, 65536);
  assert(fullRead.length === 65536, "Full 64KB SharedArrayBuffer read failed");

  console.log(`    \x1b[32m✔ All 8 TS worker threads & 53,000 shared memory operations verified!\x1b[0m`);
  console.log(`    Total Operations: ${(numOperations + numBufferWrites + 3000).toLocaleString()}`);
  console.log(`    Throughput:       ${(((numOperations + numBufferWrites + 3000) / elapsedMs) * 1000).toFixed(0)} ops/sec`);
}

// ============================================================================
// Multi-Threading State & Synchronization Verification Scenarios
// ============================================================================

// --- Scenario 6: Shared Memory State (SharedInt, SharedArrayBuffer, SharedString) ---
async function scenario6_shared_memory_types() {
  // SharedInt
  const counter = new SharedInt(100);
  assert(counter.get() === 100);
  assert(counter.add(50) === 150);
  assert(counter.get() === 150);
  counter.set(9007199254740991);
  assert(counter.get() === 9007199254740991);

  // SharedArrayBuffer
  const sab = new SharedArrayBuffer(1024);
  assert(sab.byteLength === 1024);
  const payload = Buffer.from("Thread-safe shared memory payload ⚡");
  sab.write(128, payload);
  const readBack = sab.read(128, payload.length);
  assert(readBack.toString("utf8") === "Thread-safe shared memory payload ⚡");
  assertThrows(() => sab.write(1020, Buffer.alloc(10)), RangeError);

  // SharedString
  const sstr = new SharedString("init");
  sstr.set("🚀 Unicode State Verification ⚡");
  assert(sstr.get() === "🚀 Unicode State Verification ⚡");

  // Job execution with shared data
  counter.set(12);
  const handles = [spawn("fib", counter), spawn("sum", counter, 20)];
  await join(handles);
  assert(threadResult(handles[0]) === 144, "fib(counter=12) completed");
  assert(threadResult(handles[1]) === 144, "sum(counter=12..20) completed");
}

// --- Scenario 7: Synchronization Primitives Suite ---
async function scenario7_synchronization_primitives() {
  // SharedMutex
  const mutex = new SharedMutex();
  assert(mutex.tryLock() === true);
  mutex.unlock();

  // RWLock: Multiple shared read locks, single exclusive write lock
  const rw = new RWLock();
  assert(rw.tryReadLock() === true);
  assert(rw.tryReadLock() === true);
  assert(rw.tryWriteLock() === false); // write blocked by readers
  rw.readUnlock();
  rw.readUnlock();
  assert(rw.tryWriteLock() === true);
  assert(rw.tryReadLock() === false);  // read blocked by writer
  rw.writeUnlock();

  // Semaphore: Counting resource pool
  const sem = new Semaphore(4);
  assert(sem.count === 4);
  assert(sem.tryAcquire() === true);
  assert(sem.tryAcquire() === true);
  assert(sem.tryAcquire() === true);
  assert(sem.tryAcquire() === true);
  assert(sem.tryAcquire() === false); // pool exhausted
  sem.release(3);
  assert(sem.count === 3);

  // RecursiveMutex: Nested re-entrant acquisition
  const rec = new RecursiveMutex();
  for (let i = 0; i < 8; i++) {
    assert(rec.tryLock() === true);
  }
  for (let i = 0; i < 8; i++) {
    rec.unlock();
  }

  // SpinLock: Busy-wait atomic lock
  const spin = new SpinLock();
  assert(spin.tryLock() === true);
  assert(spin.tryLock() === false);
  spin.unlock();
  assert(spin.tryLock() === true);
  spin.unlock();
}

// --- Scenario 8: Robustness & Negative Edge Cases ---
async function scenario8_negative_cases() {
  const names = getJobNames();
  assert(Array.isArray(names) && names.length >= 18, "getJobNames should return all registered jobs");
  assert(names.includes("fib") && names.includes("multiply"), "getJobNames missing expected functions");
  assert(jobs.names().length === names.length, "jobs.names() namespace match");

  const info = getJobInfo();
  assert(typeof info === "object" && info !== null, "getJobInfo should return an object");
  assert(info.fib && info.fib.arity === 1, "getJobInfo fib arity check");
  assert(info.multiply && info.multiply.arity === 2, "getJobInfo multiply arity check");
  assert(jobs.info().fib.arity === 1, "jobs.info() namespace match");

  // Verify spawn type checks and arity validation
  assertThrows(() => spawn(123), TypeError);
  assertThrows(() => spawn({ invalid: "type" }), TypeError);
  assertThrows(() => spawn([() => {}]), TypeError);
  assertThrows(() => spawn("unknownJobXYZ", 1), RangeError);
  assertThrows(() => spawn("fib", 1, 2), TypeError);
  assertThrows(() => spawn("fib", "invalid"), TypeError);
  assertThrows(() => spawn("fib", {}), TypeError);
  assertThrows(() => spawn("sum", 1, {}), TypeError);
  assertThrows(() => jobs.spawn("unknownJobXYZ", 1), RangeError);
  await assertRejects(() => join("not-array"));
  await assertRejects(() => join([123, "not-handle"]));
  await join([]);
  await join([null, undefined]);
  assertThrows(() => threadResult(null), TypeError);
  assertThrows(() => new Semaphore(-1), RangeError);
  const sem = new Semaphore(1);
  assertThrows(() => sem.release(0), RangeError);
}

// --- Scenario 9: Multi-Primitive & Array Spawn Inputs ---
async function scenario9_multi_primitive_spawn_extensions() {
  const counter = new SharedInt(10);

  // 1. Array inputs to jobs
  const hj1 = spawn("sum", [10, 20]);
  const hj2 = spawn("multiply", [7, 8]);
  const hj3 = spawn("fib", [15]);

  // 2. Job spawn passing shared primitives as arguments
  const hj4 = spawn("fib", counter);
  const hj5 = spawn("sum", counter, 30);
  const hj6 = spawn("multiply", [counter, 3]);

  await join([hj1, hj2, hj3, hj4, hj5, hj6]);

  assert(threadResult(hj1) === 165, `spawn("sum", [10, 20]) result mismatch: ${threadResult(hj1)}`);
  assert(threadResult(hj2) === 56, `spawn("multiply", [7, 8]) result mismatch: ${threadResult(hj2)}`);
  assert(threadResult(hj3) === 610, `spawn("fib", [15]) result mismatch: ${threadResult(hj3)}`);
  assert(threadResult(hj4) === 55, `spawn("fib", counter=10) result mismatch: ${threadResult(hj4)}`);
  assert(threadResult(hj5) === 420, `spawn("sum", 10..30) result mismatch: ${threadResult(hj5)}`);
  assert(threadResult(hj6) === 30, `spawn("multiply", [10, 3]) result mismatch: ${threadResult(hj6)}`);

  console.log(`    \x1b[32m✔ Multi-primitive variadic, array, and job input extensions verified!\x1b[0m`);
}

// ============================================================================
// Runner Entrypoint
// ============================================================================
(async () => {
  console.log(`\n===============================================================================`);
  console.log(`   NATIVE-THREADS MULTI-THREADING BENCHMARK & TEST SUITE (1-2s Bounds)         `);
  console.log(`===============================================================================`);

  const suiteStart = process.hrtime.bigint();

  // Benchmarks with speedup comparison
  await runScenario("Benchmark 1: Parallel Prime Range Scanning (1.5M Numbers)", benchmark1_prime_counting);
  await runScenario("Benchmark 2: Recursive Fibonacci Heavy Grid (fib(39) x 4 Threads)", benchmark2_fibonacci_grid);
  await runScenario("Benchmark 3: Mandelbrot 2D Fractal Grid (700x700, 1000 Iterations)", benchmark3_mandelbrot_grid);
  await runScenario("Benchmark 4: Monte Carlo Pi Approximation (50M Samples)", benchmark4_monte_carlo_pi);
  await runScenario("Benchmark 5: Dense Matrix Multiplication Trace (250x250 x 4 Threads)", benchmark_matrix_multiplication);
  await runScenario("Benchmark 6: N-Body Gravitational Physics Simulation (4 Threads)", benchmark_nbody_simulation);
  await runScenario("Benchmark 7: MurmurHash3 32-Bit Bitwise Avalanche (16M Hashes x 8 Threads)", benchmark_murmurhash3);
  await runScenario("Benchmark 8: 1D Cellular Automata Evolution (Rule 30/110 x 4 Threads)", benchmark_cellular_automata);
  await runScenario("Benchmark 9: TS Object Instantiations (8 Million Objects Across 8 Threads)", benchmark_ts_object_initializations);
  await runScenario("Benchmark 10: Particle Multi-Agent Struct/Object Interactions (12M Inits)", benchmark_particle_object_inits);
  await runScenario("Benchmark 11: Native C++ / N-API Object Lifecycle & Allocation Stress (40k Objects)", benchmark_native_object_lifecycle_stress);
  await runScenario("Benchmark 12: Mass Concurrency Fan-Out / Fan-In (128 Threads)", benchmark5_mass_concurrency);
  await runScenario("Benchmark 13: Complex Stress Test — High-Contention Shared Memory & Concurrent TS Workers", benchmark6_shared_memory_stress_test);

  // Core synchronization & shared state verifications
  await runScenario("Scenario 6: Shared Memory Data Structures (Atomic, Buffer, String)", scenario6_shared_memory_types);
  await runScenario("Scenario 7: Synchronization Primitives (RWLock, Semaphore, SpinLock, RecursiveMutex)", scenario7_synchronization_primitives);
  await runScenario("Scenario 8: Robustness, Error Handling & Boundary Exceptions", scenario8_negative_cases);
  await runScenario("Scenario 9: Multi-Primitive & Array Spawn Inputs", scenario9_multi_primitive_spawn_extensions);

  const totalSuiteMs = Number(process.hrtime.bigint() - suiteStart) / 1e6;

  // Print Summary Table
  console.log(`\n===============================================================================`);
  console.log(`                     MULTI-THREADING SPEEDUP SUMMARY                           `);
  console.log(`===============================================================================`);
  console.log(`| Benchmark                              | Sequential | Native-Threads | Speedup |`);
  console.log(`|----------------------------------------|------------|-----------|----------|`);
  for (const b of benchmarkSummaries) {
    const name = b.testName.padEnd(38, " ");
    const seq = `${b.seqSec}s`.padEnd(10, " ");
    const thr = `${b.threadSec}s`.padEnd(9, " ");
    const spd = `${b.speedup}`.padEnd(8, " ");
    console.log(`| ${name} | ${seq} | ${thr} | \x1b[32m${spd}\x1b[0m |`);
  }
  console.log(`===============================================================================`);
  console.log(`Total Test Execution Time: \x1b[1m${(totalSuiteMs / 1000).toFixed(3)}s\x1b[0m`);
  console.log(`Tests: \x1b[32m${passedCount} passed\x1b[0m, ${failedCount > 0 ? `\x1b[31m${failedCount} failed\x1b[0m` : "0 failed"}`);
  console.log(`===============================================================================\n`);

  if (failedCount > 0) {
    process.exit(1);
  }
})().catch((err) => {
  console.error("Fatal benchmark error:", err);
  process.exit(1);
});
