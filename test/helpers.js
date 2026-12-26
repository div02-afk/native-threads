"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { unloadJobs } = require("..");

const ROOT = path.resolve(__dirname, "..");
const FIXTURE = path.join(__dirname, "fixtures", "jobs.ts");

/** Creates a temp directory containing `files`, removed when the test ends. */
function tempProject(t, files = {}) {
  // The space guards against unquoted paths in toolchain commands.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "native threads-"));
  t.after(() => {
    unloadJobs(); // Windows cannot delete a library that is still loaded
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

/**
 * Runs `script` in its own Node process, for behaviour that would otherwise
 * take the test runner down with it. `nt` is the library, FIXTURE its jobs.
 */
function runIsolated(script, { cwd = ROOT, args = [] } = {}) {
  const prelude = `const nt = require(${JSON.stringify(ROOT)}); const FIXTURE = ${JSON.stringify(FIXTURE)};`;
  const { status, signal, stdout, stderr } = spawnSync(
    process.execPath, [...args, "-e", `${prelude}\n${script}`],
    { cwd, encoding: "utf-8", timeout: 60_000 }
  );
  return { status, signal, stdout: stdout.trim(), stderr };
}

module.exports = { FIXTURE, ROOT, runIsolated, tempProject };
