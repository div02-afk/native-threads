"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { before, describe, test } = require("node:test");
const nt = require("..");
const { FIXTURE, ROOT, runIsolated } = require("./helpers");

const { join, spawn, threadResult } = nt;

async function run(name, ...args) {
  const handle = spawn(name, ...args);
  await join([handle]);
  return threadResult(handle);
}

before(() => nt.loadJobs(FIXTURE));

describe("spawn", () => {
  test("runs jobs with variadic and array arguments", async () => {
    assert.equal(await run("add", 2, 3), 5);
    assert.equal(await run("add", [2, 3]), 5);
    assert.equal(await run("answer"), 42);
    assert.equal(await run("answer", []), 42);
  });

  test("supports arrow functions, imported helpers and 16 parameters", async () => {
    assert.equal(await run("quadruple", 5), 20);
    assert.equal(await run("sum16", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16), 1720);
  });

  test("passes a SharedInt's value at spawn time", async () => {
    const counter = new nt.SharedInt(10);
    const handle = spawn("add", counter, 5);
    counter.set(1000);
    await join([handle]);
    assert.equal(threadResult(handle), 15);
  });

  test("gives every spawn fresh module state", async () => {
    assert.deepEqual([await run("countCalls"), await run("countCalls")], [1, 1]);
  });

  test("rejects invalid calls", () => {
    assert.throws(() => spawn(123), TypeError);
    assert.throws(() => spawn("missing", 1), RangeError);
    assert.throws(() => spawn("fib"), /expects 1 argument\(s\), got 0/);
    assert.throws(() => spawn("fib", 1, 2), TypeError);
    assert.throws(() => spawn("fib", "1"), TypeError);
    assert.throws(() => spawn("fib", {}), TypeError);
    assert.throws(() => spawn("fib", Object.create(nt.SharedInt.prototype)), TypeError);
  });

  test("runs many threads at once", async () => {
    const handles = Array.from({ length: 128 }, (_, i) => spawn("add", i, 1));
    await join(handles);
    assert.deepEqual(handles.map(threadResult), handles.map((_, i) => i + 1));
  });
});

describe("join and threadResult", () => {
  test("threadResult is undefined while running and for void jobs", async () => {
    const handle = spawn("fib", 32);
    assert.equal(threadResult(handle), undefined);
    await join([handle]);
    assert.equal(threadResult(handle), 2178309);
    assert.equal(await run("noResult", 5), undefined);
  });

  test("the same handle can be joined repeatedly and concurrently", async () => {
    for (let i = 0; i < 20; i++) {
      const handle = spawn("fib", 20);
      await Promise.all([join([handle]), join([handle, handle]), join([handle])]);
      await join([handle]);
      assert.equal(threadResult(handle), 6765);
    }
  });

  test("ignores empty entries and rejects invalid ones", async () => {
    await join([]);
    await join([null, undefined]);
    await assert.rejects(join("nope"), TypeError);
    await assert.rejects(join([123]), /index 0 is not a thread handle/);
    assert.throws(() => threadResult(null), TypeError);
  });

  test("does not occupy libuv workers while waiting", async () => {
    // The default pool has 4 workers; 8 blocked joins used to starve it.
    const joins = Array.from({ length: 8 }, () => join([spawn("fib", 38)]));
    let joined = false;
    const all = Promise.all(joins).then(() => (joined = true));
    await fs.promises.readFile(__filename);
    assert.equal(joined, false);
    await all;
  });
});

describe("failures", () => {
  test("an uncaught throw rejects join, every time, and spares the process", async () => {
    const bad = spawn("failAbove", 10, 5);
    const slow = spawn("fib", 32);
    await assert.rejects(join([bad, slow]), /Job 'failAbove' failed: Error: too big: 10$/);
    assert.equal(threadResult(slow), 2178309, "join waits for the remaining jobs");
    await assert.rejects(join([bad]), /too big/);
    assert.throws(() => threadResult(bad), /too big/);
    assert.equal(await run("failAbove", 1, 5), 1);
  });
});

describe("lifetimes", () => {
  const LOAD = "nt.loadJobs(FIXTURE);";

  test("handles may be collected while their job is running", () => {
    const result = runIsolated(
      `${LOAD}
      (async () => {
        const joins = Array.from({ length: 40 }, () => nt.join([nt.spawn("allocate", 200000)]));
        for (let i = 0; i < 40; i++) nt.spawn("allocate", 200000);
        for (let i = 0; i < 20; i++) { gc(); await new Promise((r) => setTimeout(r, 2)); }
        await Promise.all(joins);
        console.log("ok");
      })();`,
      { args: ["--expose-gc"] }
    );
    assert.equal(result.stdout, "ok", JSON.stringify(result));
    assert.equal(result.status, 0);
  });

  test("jobs survive their library being unloaded or replaced", () => {
    const result = runIsolated(`${LOAD}
      const handles = [nt.spawn("fib", 38), nt.spawn("fib", 38)];
      nt.unloadJobs();
      nt.loadJobs(FIXTURE);
      nt.unloadJobs();
      nt.join(handles).then(() => console.log(handles.map(nt.threadResult).join()));`);
    assert.equal(result.stdout, "39088169,39088169", JSON.stringify(result));
    assert.equal(result.status, 0);
  });

  test("the process can exit while jobs are running", () => {
    const natural = runIsolated(`${LOAD} nt.spawn("fib", 45);`);
    assert.equal(natural.status, 0, JSON.stringify(natural));
    const explicit = runIsolated(`${LOAD} nt.join([nt.spawn("fib", 45)]); setTimeout(() => process.exit(0), 20);`);
    assert.equal(explicit.status, 0, JSON.stringify(explicit));
  });

  test("works inside worker_threads", () => {
    const result = runIsolated(`${LOAD}
      const { Worker } = require("node:worker_threads");
      const source = \`const { parentPort, workerData } = require("node:worker_threads");
        const nt = require(workerData);
        const h = nt.spawn("add", new nt.SharedInt(1), 2);
        nt.join([h]).then(() => parentPort.postMessage(nt.threadResult(h)));\`;
      let pending = 4;
      for (let i = 0; i < 4; i++) {
        new Worker(source, { eval: true, workerData: ${JSON.stringify(ROOT)} }).on("message", (value) => {
          const h = nt.spawn("add", new nt.SharedInt(value), 1);
          nt.join([h]).then(() => { if (--pending === 0) console.log(nt.threadResult(h)); });
        });
      }`);
    assert.equal(result.stdout, "4", JSON.stringify(result));
    assert.equal(result.status, 0);
  });
});
