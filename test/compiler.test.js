"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, test } = require("node:test");
const nt = require("..");
const { parseJobExports } = require("../src/job_compiler");
const { runIsolated, tempProject } = require("./helpers");

async function run(name, ...args) {
  const handle = nt.spawn(name, ...args);
  await nt.join([handle]);
  return nt.threadResult(handle);
}

describe("parseJobExports", () => {
  const parse = (t, code) => parseJobExports(path.join(tempProject(t, { "jobs.ts": code }), "jobs.ts"));

  test("finds functions and arrow functions", (t) => {
    const jobs = parse(t, `
      import type { SharedInt, RWLock as Lock } from "native-threads";
      export function a(x: number, y: number,): number { return x + y; }
      export const b = (x: number): void => {};
      export function c() { return 1; }
      export function d(count: SharedInt, x, lock: Lock) {}
      export const notAJob = (1 + 2);
      function internal(s: string): string { return s; }
      // export function commented(): number { return 1; }
      const text = "export function quoted(): number {";
    `);
    assert.deepEqual(
      jobs.map(({ name, params, returnType }) => [name, params, returnType]),
      [
        ["a", ["number", "number"], "number"],
        ["b", ["number"], "void"],
        ["c", [], "number"],
        ["d", ["SharedInt", "number", "RWLock"], "number"],
      ]
    );
  });

  for (const [reason, code] of [
    [/unsupported type 'string'/, "export function f(a: string): number { return 1; }"],
    [/return type 'number\[\]'/, "export function f(): number[] { return []; }"],
    [/optional, default/, "export function f(a: number = 1): number { return a; }"],
    [/optional, default/, "export function f(a?: number): number { return 1; }"],
    [/optional, default/, "export function f(...a: number): number { return 1; }"],
    [/async/, "export async function f(): Promise<number> { return 1; }"],
    [/generic/, "export function f<T>(a: number): number { return a; }"],
    [/maximum 16/, `export function f(${Array.from({ length: 17 }, (_, i) => `a${i}`)}): number { return 1; }`],
  ]) {
    test(`rejects: ${code.slice(0, 60)}`, (t) => assert.throws(() => parse(t, code), reason));
  }
});

describe("building and loading", () => {
  test("caches builds, tracks imports and hot-reloads edits", async (t) => {
    const dir = tempProject(t, {
      "jobs.ts": `import { factor } from "./lib/factor.ts";\nexport function scale(n: number): number { return n * factor(); }`,
      "lib/factor.ts": "export function factor(): number { return 2; }",
    });
    const options = { inputPath: path.join(dir, "jobs.ts"), outputDir: path.join(dir, ".native-threads") };

    const first = nt.buildJobSharedLibrary(options);
    assert.equal(first.cached, false);
    assert.equal(nt.buildJobSharedLibrary(options).cached, true);
    nt.loadJobs(options.inputPath);
    assert.equal(await run("scale", 10), 20);

    fs.writeFileSync(path.join(dir, "lib", "factor.ts"), "export function factor(): number { return 3; }");
    nt.loadJobs(options.inputPath);
    assert.equal(await run("scale", 10), 30);

    // Only the manifest and libraries remain; intermediates are cleaned up.
    const leftovers = fs.readdirSync(options.outputDir).filter((name) => !/^jobs[-.]/.test(name));
    assert.deepEqual(leftovers, []);

    nt.loadJobs(options.inputPath, { force: true });
    assert.equal(await run("scale", 10), 30);

    // Prebuilt artifacts load without the compiler, by manifest, path or object.
    const manifestPath = path.join(options.outputDir, "jobs.manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    const libraryPath = path.join(options.outputDir, manifest.library);
    for (const args of [[manifestPath], [libraryPath], [manifest, { libraryPath }]]) {
      nt.unloadJobs();
      assert.deepEqual(nt.getJobNames(), []);
      assert.equal(nt.loadJobs(...args), true);
      assert.deepEqual(nt.getJobInfo(), { scale: { arity: 1 } });
    }
  });

  test("compiles every file in a directory", async (t) => {
    const dir = tempProject(t, {
      "a.ts": "export function one(): number { return 1; }",
      "b.ts": "export function init(): number { return 2; }", // also a runtime symbol name
      "types.d.ts": "export function ignored(s: string): void;",
    });
    nt.loadJobs(dir);
    assert.deepEqual(nt.getJobNames(), ["one", "init"]);
    assert.equal(await run("init"), 2);
  });

  test("reports duplicate, missing and uncompilable jobs", (t) => {
    const same = "export function same(): number { return 1; }";
    assert.throws(() => nt.loadJobs(tempProject(t, { "a.ts": same, "b.ts": same })), /exported more than once/);
    assert.throws(() => nt.loadJobs(tempProject(t, { "a.ts": "const x = 1;" })), /No exported job functions/);
    assert.throws(() => nt.loadJobs(tempProject(t)), /No .ts job files/);
    assert.throws(() => nt.loadJobs("does-not-exist.ts"), /does not exist/);
    assert.throws(() => nt.loadJobs(42), TypeError);
    const broken = tempProject(t, { "jobs.ts": "export function f(): number { return missing; }" });
    assert.throws(() => nt.loadJobs(broken), /missing/);
    assert.deepEqual(fs.readdirSync(path.join(broken, ".native-threads")), []);
  });
});

describe("automatic discovery", () => {
  const script = `
    const h = nt.spawn("two");
    nt.join([h]).then(() => {
      console.log(nt.threadResult(h));
      nt.unloadJobs();
      console.log(nt.getJobNames().length);
    });`;

  test("loads jobs.ts from the working directory, but not after an unload", (t) => {
    const cwd = tempProject(t, { "jobs.ts": "export function two(): number { return 2; }" });
    const result = runIsolated(script, { cwd });
    assert.deepEqual(result.stdout.split(/\s+/), ["2", "0"], JSON.stringify(result));
  });

  test("surfaces compile errors", (t) => {
    const cwd = tempProject(t, { "jobs.ts": "export function two(s: string): number { return 2; }" });
    assert.match(runIsolated(script, { cwd }).stderr, /unsupported type 'string'/);
  });
});
