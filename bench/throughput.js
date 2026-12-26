"use strict";

// Compares the same TypeScript functions run three ways:
//   JS         in this process, on V8
//   1 thread   compiled by native-threads, one job at a time
//   N threads  compiled by native-threads, all jobs at once

const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { join, loadJobs, spawn, threadResult } = require("..");

const JOBS = path.resolve(__dirname, "../example/complex/workers.ts");
const REPEATS = 3;

const range = (count, toArgs) => Array.from({ length: count }, (_, i) => toArgs(i));

const WORKLOADS = [
  ["Prime counting (1.5M)", "countPrimes", range(8, (i) => [i * 187500 + 1, (i + 1) * 187500])],
  ["Recursive fib(38)", "fib", range(8, () => [38])],
  ["Mandelbrot (700x700)", "mandelbrotRegion",
    range(8, (i) => [-2, 1, -1.5 + i * 0.375, -1.5 + (i + 1) * 0.375, 700, 87, 1000])],
  ["Monte Carlo pi (50M samples)", "monteCarloPi", range(8, (i) => [6250000, (i + 1) * 65537])],
  ["Pairwise distances (100 bodies)", "nBodySimulation", range(8, (i) => [3000, 100, (i + 1) * 101])],
  ["MurmurHash3 (16M hashes)", "murmurHash3Bench", range(8, (i) => [2000000, (i + 1) * 997])],
  ["Cellular automata", "cellularAutomata1D", range(8, (i) => [[30, 90, 110, 184][i % 4], 31, 60000, i + 42])],
  ["Object allocation (16M)", "objectCreationBench", range(8, (i) => [1000000, (i + 1) * 73])],
];

/** Median wall time of `REPEATS` runs, after one warm-up run. */
async function measure(run) {
  const results = await run();
  const times = [];
  for (let i = 0; i < REPEATS; i++) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  return { results, ms: times.sort((a, b) => a - b)[REPEATS >> 1] };
}

async function main() {
  loadJobs(JOBS);
  const js = await import(pathToFileURL(JOBS));

  console.log(`${os.cpus()[0].model.trim()}, ${os.availableParallelism()} logical CPUs, ` +
    `${process.platform}-${process.arch}, Node ${process.version}\n`);
  console.log("| Workload (8 jobs) | JS (V8) | Native, 1 thread | Native, 8 threads | vs. JS | Scaling |");
  console.log("| :--- | ---: | ---: | ---: | ---: | ---: |");

  for (const [label, job, calls] of WORKLOADS) {
    const inline = await measure(() => calls.map((args) => js[job](...args)));
    const serial = await measure(async () => {
      const results = [];
      for (const args of calls) {
        const handle = spawn(job, args);
        await join([handle]);
        results.push(threadResult(handle));
      }
      return results;
    });
    const parallel = await measure(async () => {
      const handles = calls.map((args) => spawn(job, args));
      await join(handles);
      return handles.map(threadResult);
    });

    for (const { results } of [serial, parallel]) {
      if (results.some((value, i) => value !== inline.results[i])) {
        throw new Error(`${job}: native results differ from JavaScript`);
      }
    }
    const ms = ({ ms }) => `${ms.toFixed(0)} ms`;
    const ratio = (a, b) => `${(a.ms / b.ms).toFixed(1)}x`;
    console.log(`| ${label} | ${ms(inline)} | ${ms(serial)} | ${ms(parallel)} | ` +
      `**${ratio(inline, parallel)}** | ${ratio(serial, parallel)} |`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
