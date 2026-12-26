"use strict";

// Measures what operations on shared objects cost inside jobs, alone and with
// 8 threads competing for the same object.

const os = require("node:os");
const path = require("node:path");
const nt = require("..");

const REPEATS = 5;
const THREADS = 8;

const OPERATIONS = [
  ["`SharedInt.add()`", "addInt", () => new nt.SharedInt(), 1_000_000],
  ["`SharedArrayBuffer.getFloat64()`", "getFloat64", () => new nt.SharedArrayBuffer(4096), 1_000_000],
  ["`SharedArrayBuffer.int32()` element read", "readView", () => new nt.SharedArrayBuffer(4096), 50_000_000],
  ["`SharedArrayBuffer.int32()` element write", "writeView", () => new nt.SharedArrayBuffer(4096), 50_000_000],
  ["`SharedArrayBuffer.read()`, 4 KiB", "read4K", () => new nt.SharedArrayBuffer(4096), 100_000],
  ["`SharedString.get()`, 32 characters", "getString", () => new nt.SharedString("x".repeat(32)), 100_000],
  ["`SharedMutex` lock and unlock", "lockMutex", () => new nt.SharedMutex(), 200_000],
  ["`SpinLock` lock and unlock", "lockSpin", () => new nt.SpinLock(), 200_000],
];

/** Median nanoseconds per operation, as each of `threads` jobs experiences it. */
async function measure(threads, times, job, ...args) {
  const samples = [];
  for (let i = -1; i < REPEATS; i++) {
    const start = performance.now();
    await nt.join(Array.from({ length: threads }, () => nt.spawn(job, ...args, times)));
    if (i >= 0) samples.push(((performance.now() - start) * 1e6) / times); // the first run is warm-up
  }
  return samples.sort((a, b) => a - b)[REPEATS >> 1];
}

const format = (ns) => `${ns.toFixed(ns < 10 ? 1 : 0)} ns`;

async function main() {
  nt.loadJobs(path.join(__dirname, "shared-jobs.ts"));
  console.log(`${os.cpus()[0].model.trim()}, ${os.availableParallelism()} logical CPUs, ` +
    `${process.platform}-${process.arch}, Node ${process.version}\n`);
  console.log(`| Operation | 1 thread | ${THREADS} threads, same object |`);
  console.log("| :--- | ---: | ---: |");
  for (const [label, job, create, times] of OPERATIONS) {
    const alone = await measure(1, times, job, create());
    const contended = await measure(THREADS, times, job, create());
    console.log(`| ${label} | ${format(alone)} | ${format(contended)} |`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
