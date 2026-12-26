"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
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

  test("compiles in a deeply nested folder", async (t) => {
    const nested = path.join(...Array(5).fill("a-rather-long-folder"));
    const dir = tempProject(t, { [path.join(nested, "jobs.ts")]: "export function deep(): number { return 3; }" });
    nt.loadJobs(path.join(dir, nested));
    assert.equal(await run("deep"), 3);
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

describe("scriptc as a separate install", () => {
  const code = "export function one(): number { return 1; }";

  /** Makes scriptc impossible to find until the test ends. */
  function hideScriptc(t) {
    const resolve = Module._resolveFilename;
    t.mock.method(Module, "_resolveFilename", function (request, ...rest) {
      if (request.startsWith("scriptc/")) throw new Error("not installed");
      return resolve.call(this, request, ...rest);
    });
  }

  test("is not needed for jobs that are already compiled", async (t) => {
    const dir = tempProject(t, { "jobs.ts": code });
    nt.loadJobs(dir);
    hideScriptc(t);
    nt.loadJobs(dir);
    assert.equal(await run("one"), 1);

    fs.appendFileSync(path.join(dir, "jobs.ts"), "\n");
    assert.throws(() => nt.loadJobs(dir), /jobs changed since .*npm install --save-dev scriptc@/);
  });

  test("is asked for when there is something to compile", (t) => {
    hideScriptc(t);
    const dir = tempProject(t, { "jobs.ts": code });
    assert.throws(() => nt.loadJobs(dir), /not been compiled yet.*npm install --save-dev scriptc@/);
    assert.equal(fs.existsSync(path.join(dir, ".native-threads")), false);
  });

  test("is taken from the project first, and must be a supported version", (t) => {
    const dir = tempProject(t, {
      "jobs.ts": code,
      "node_modules/scriptc/package.json": JSON.stringify({ version: "0.7.1", bin: { scriptc: "cli.js" } }),
    });
    assert.throws(() => nt.loadJobs(dir), /scriptc 0\.7\.1 is not supported/);
  });

  test("is set up again if another process was doing so", (t) => {
    // Stands in for scriptc: fails twice like the real one does on Windows.
    const cli = `
      const fs = require("node:fs");
      if (process.argv[2] === "build") throw new Error("setups: " + fs.readFileSync(__dirname + "/log"));
      fs.appendFileSync(__dirname + "/log", "x");
      if (fs.readFileSync(__dirname + "/log").length < 3) throw new Error("EPERM: operation not permitted, rename");`;
    const dir = tempProject(t, {
      "jobs.ts": code,
      "node_modules/scriptc/package.json": JSON.stringify({ version: "0.6.0", bin: { scriptc: "cli.js" } }),
      "node_modules/scriptc/cli.js": cli,
    });
    assert.throws(() => nt.loadJobs(dir), /setups: xxx/);
  });

  test("is run again if another process replaced it, but not after other errors", (t) => {
    // Stands in for scriptc: its executable is replaced during the first build.
    const cli = `
      const fs = require("node:fs");
      const executable = __dirname + "/bin/scriptc.exe";
      const replace = () => {
        fs.mkdirSync(__dirname + "/bin", { recursive: true });
        fs.writeFileSync(executable + ".new", "");
        fs.renameSync(executable + ".new", executable);
      };
      fs.appendFileSync(__dirname + "/log", process.argv[2] + " ");
      const log = fs.readFileSync(__dirname + "/log", "utf8");
      if (process.argv[2] !== "build") return replace();
      if (log === "--version build ") replace();
      throw new Error("runs: " + log);`;
    const dir = tempProject(t, {
      "jobs.ts": code,
      "node_modules/scriptc/package.json": JSON.stringify({ version: "0.6.0", bin: { scriptc: "cli.js" } }),
      "node_modules/scriptc/cli.js": cli,
    });
    assert.throws(() => nt.loadJobs(dir), /runs: --version build build \r?\n/);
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
