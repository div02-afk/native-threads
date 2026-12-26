"use strict";

// Measures the overhead of starting jobs, next to the equivalent operations
// with node:worker_threads. The jobs themselves do next to nothing.

const { once } = require("node:events");
const os = require("node:os");
const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { join, loadJobs, spawn, threadResult } = require("..");

const JOBS = path.resolve(__dirname, "../example/simple/workers.ts");
const WORKER = `
  const { parentPort } = require("node:worker_threads");
  parentPort.on("message", ([a, b]) => parentPort.postMessage(a * b));`;

/** Runs `operation` repeatedly and returns sorted timings in microseconds. */
async function sample(count, operation) {
  const times = [];
  for (let i = -Math.ceil(count / 10); i < count; i++) {
    const elapsed = await operation();
    if (i >= 0) times.push(elapsed * 1000); // the first 10% are warm-up
  }
  return times.sort((a, b) => a - b);
}

async function timed(operation) {
  const start = performance.now();
  await operation();
  return performance.now() - start;
}

const reply = (worker, message) => {
  const response = once(worker, "message"); // also rejects on "error"
  worker.postMessage(message);
  return response;
};

function report(label, times, perSample = 1) {
  const at = (quantile) => {
    const value = times[Math.floor((times.length - 1) * quantile)] / perSample;
    return value >= 1000 ? `${(value / 1000).toFixed(1)} ms` : `${value.toFixed(1)} µs`;
  };
  console.log(`| ${label} | ${at(0.5)} | ${at(0.95)} | ${at(0.99)} |`);
}

async function main() {
  const compile = await timed(() => loadJobs(JOBS, { force: true }));
  const cachedLoad = await sample(20, () => timed(() => loadJobs(JOBS)));

  console.log(`${os.cpus()[0].model.trim()}, ${os.availableParallelism()} logical CPUs, ` +
    `${process.platform}-${process.arch}, Node ${process.version}\n`);
  console.log("| Operation | p50 | p95 | p99 |");
  console.log("| :--- | ---: | ---: | ---: |");

  report("`spawn()` call alone", await sample(2000, async () => {
    const start = performance.now();
    const handle = spawn("multiply", 6, 7);
    const elapsed = performance.now() - start;
    await join([handle]);
    return elapsed;
  }));

  report("Start a thread, run a job, get the result", await sample(2000, () =>
    timed(async () => {
      const handle = spawn("multiply", 6, 7);
      await join([handle]);
      threadResult(handle);
    })
  ));

  report("The same, per job, 100 at a time", await sample(100, () =>
    timed(() => join(Array.from({ length: 100 }, () => spawn("multiply", 6, 7))))
  ), 100);

  report("`worker_threads`: start a Worker, get a result", await sample(50, async () => {
    let worker;
    const elapsed = await timed(() => {
      worker = new Worker(WORKER, { eval: true });
      return reply(worker, [6, 7]);
    });
    await worker.terminate();
    return elapsed;
  }));

  const running = new Worker(WORKER, { eval: true });
  report("`worker_threads`: message a running Worker", await sample(2000, () =>
    timed(() => reply(running, [6, 7]))
  ));
  await running.terminate();

  console.log(`\nLoading jobs: ${compile.toFixed(0)} ms to compile, ` +
    `${(cachedLoad[cachedLoad.length >> 1] / 1000).toFixed(1)} ms when cached`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
