import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  jobs,
  sync,
  shared,
  spawn,
  join,
  threadResult,
} from "native-threads";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function demoJobPool() {
  console.log("\n--- [1] Parallel Job Pool (Primes, Monte Carlo Pi, Mandelbrot) ---");

  const startTime = process.hrtime.bigint();

  // Spawning 8 parallel compute jobs via unified spawn(jobName, ...args)
  const handles = [
    spawn("countPrimes", 1, 500000),
    spawn("countPrimes", 500001, 1000000),
    spawn("monteCarloPi", 10000000, 12345),
    spawn("monteCarloPi", 10000000, 67890),
    spawn("mandelbrotRegion", -2.0, 1.0, -1.5, 0.0, 400, 200, 500),
    spawn("mandelbrotRegion", -2.0, 1.0, 0.0, 1.5, 400, 200, 500),
    spawn("nBodySimulation", 1000, 50, 42),
    spawn("matrixMultiplyTrace", 100, 99),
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
  console.log("\n--- [2] Thread-Safe Shared Memory Data Structures (shared.*) ---");

  // shared.Int
  const counter = new shared.Int(100);
  counter.add(25);
  console.log(`    ✔ shared.Int initial: 100 + 25 = ${counter.get()}`);

  // shared.Buffer
  const sab = new shared.Buffer(1024);
  const msg = Buffer.from("Native-Threads Shared Memory High-Speed Payload 🚀");
  sab.write(0, msg);
  const readBack = sab.read(0, msg.length);
  console.log(`    ✔ shared.Buffer payload: "${readBack.toString("utf8")}"`);

  // shared.String
  const sharedStr = new shared.String("initial_state");
  sharedStr.set("state_updated_by_controller");
  console.log(`    ✔ shared.String value: "${sharedStr.get()}"`);

  // Four jobs render one image together, claiming rows from a shared counter
  const [width, height] = [64, 24];
  const nextRow = new shared.Int();
  const image = new shared.Buffer(width * height);
  const handles = Array.from({ length: 4 }, () => spawn("renderMandelbrot", nextRow, image, width, height));
  await join(handles);
  console.log(`    ✔ Rows rendered per thread: ${handles.map(threadResult).join(" + ")} = ${height}`);
  for (let row = 0; row < height; row++) {
    const pixels = [...image.read(row * width, width)];
    console.log(`      ${pixels.map((value) => " .:-=+*%@"[Math.min(8, Math.floor(Math.log2(value + 1)))]).join("")}`);
  }
}

async function demoSynchronization() {
  console.log("\n--- [3] High-Performance Synchronization Primitives (sync.*) ---");

  // sync.RWLock: Shared Readers / Exclusive Writer
  const rwLock = new sync.RWLock();
  rwLock.readLock();
  console.log(`    ✔ sync.RWLock acquired read lock (shared)`);
  rwLock.readUnlock();
  rwLock.writeLock();
  console.log(`    ✔ sync.RWLock acquired write lock (exclusive)`);
  rwLock.writeUnlock();

  // sync.Semaphore: Counting Resource Pool
  const sem = new sync.Semaphore(3);
  console.log(`    ✔ sync.Semaphore initial permits: ${sem.count}`);
  sem.acquire();
  sem.acquire();
  console.log(`    ✔ sync.Semaphore permits after 2 acquires: ${sem.count}`);
  sem.release(2);
  console.log(`    ✔ sync.Semaphore permits after release(2): ${sem.count}`);

  // sync.RecursiveMutex: Re-entrant acquisition
  const recMutex = new sync.RecursiveMutex();
  recMutex.lock();
  recMutex.lock(); // Nested lock from same thread
  console.log(`    ✔ sync.RecursiveMutex acquired nested re-entrant lock`);
  recMutex.unlock();
  recMutex.unlock();

  // sync.SpinLock: Busy-wait atomic lock
  const spinLock = new sync.SpinLock();
  spinLock.lock();
  console.log(`    ✔ sync.SpinLock locked`);
  spinLock.unlock();
  console.log(`    ✔ sync.SpinLock unlocked`);
}

async function main() {
  console.log("=================================================================");
  console.log("          native-threads - Complex Example Showcase             ");
  console.log("=================================================================");

  // Load / auto-compile complex jobs using jobs.load()
  jobs.load(path.join(__dirname, "workers.ts"));

  const names = jobs.names();
  console.log(`Discovered ${names.length} registered native job functions:`);
  console.log(`[ ${names.join(", ")} ]`);

  await demoJobPool();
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
