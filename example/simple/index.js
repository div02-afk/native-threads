import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  jobs,
  shared,
  spawn,
  join,
  threadResult,
} from "native-threads";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("==================================================");
  console.log("       native-threads - Simple Example Demo       ");
  console.log("==================================================");

  // Load / auto-compile simple jobs
  jobs.load(path.join(__dirname, "workers.ts"));

  // 1. Job Reflection
  console.log("\n[1] Registered TypeScript Jobs:");
  const names = jobs.names();
  const info = jobs.info();
  for (const name of names) {
    console.log(`    - ${name} (arity: ${info[name] ? info[name].arity : "?"})`);
  }

  // 2. Running Compiled TypeScript Jobs in Parallel Threads using unified spawn()
  console.log("\n[2] Spawning Concurrent Job Threads (spawn):");
  const fibHandle = spawn("fib", 12);
  const sumHandle = spawn("sum", 1, 100);
  const multHandle = spawn("multiply", 7, 8);

  console.log("    Waiting for job threads to complete...");
  await join([fibHandle, sumHandle, multHandle]);

  console.log(`    ✔ fib(12)        = ${threadResult(fibHandle)}`);
  console.log(`    ✔ sum(1..100)    = ${threadResult(sumHandle)}`);
  console.log(`    ✔ multiply(7, 8) = ${threadResult(multHandle)}`);

  // 3. Shared Memory & Worker Integration
  console.log("\n[3] Spawning Jobs with Shared Memory Inputs:");
  const counter = new shared.Int(10);

  const h1 = spawn("sum", counter, 20);
  const h2 = spawn("multiply", counter, 5);
  await join([h1, h2]);

  console.log(`    ✔ sum(counter=10..20)    = ${threadResult(h1)}`);
  console.log(`    ✔ multiply(counter=10, 5) = ${threadResult(h2)}`);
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
