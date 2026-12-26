"use strict";

// Compiles exported TypeScript functions into a shared library:
//
//   *.ts --(scriptc)--> static archive --(clang)--> .so / .dylib / .dll
//
// The output directory holds `jobs-<hash>.<ext>` and `jobs.manifest.json`.
// Naming libraries by content hash matters: every platform loader returns the
// already-loaded image when asked for the same path again, so an edited library
// is only picked up by a running process if its path changes too.

const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// Bump when the generated code or manifest changes incompatibly.
const CACHE_VERSION = 2;
// Mirrors kMaxJobArity in src/job_registry.h.
const MAX_ARITY = 16;

const MANIFEST_NAME = "jobs.manifest.json";
const ABI_PREFIX = "native_threads_";
const JOB_PREFIX = "native_threads_job_";
const INIT_SYMBOL = "native_threads_jobs_init";
const PANIC_SINK_SYMBOL = "native_threads_jobs_set_panic_sink";

// ---------------------------------------------------------------------------
// Source discovery and parsing
// ---------------------------------------------------------------------------

const STRING_OR_COMMENT =
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

const stripComments = (code) => code.replace(STRING_OR_COMMENT, (_, string) => string ?? " ");
const stripCommentsAndStrings = (code) =>
  code.replace(STRING_OR_COMMENT, (_, string) => (string ? '""' : " "));

/** Index just past the bracket matching the one at `open`, or -1. */
function skipBrackets(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if ("([{".includes(code[i])) depth++;
    else if (")]}".includes(code[i]) && --depth === 0) return i + 1;
  }
  return -1;
}

function parseParameters(source, fail) {
  if (!source.trim()) return [];
  const params = source.split(",").map((param) => param.trim());
  if (params.at(-1) === "") params.pop(); // trailing comma

  return params.map((param) => {
    const [, name, type] = /^([\w$]+)\s*(?::\s*((?:[^=]|=>)+))?$/.exec(param) ?? [];
    if (!name) {
      fail(`parameter '${param}' is not supported (no optional, default, rest or destructured parameters)`);
    }
    if (type !== undefined && type.trim() !== "number") {
      fail(`parameter '${name}' has unsupported type '${type.trim()}' (only 'number' is supported)`);
    }
    return name;
  });
}

/** Extracts the signature of every exported function in a TypeScript file. */
function parseJobExports(filePath) {
  const code = stripCommentsAndStrings(fs.readFileSync(filePath, "utf-8"));
  const declaration =
    /\bexport\s+(?:(async\s+)?function\s*(\*?)\s*([\w$]+)\s*([(<])|(?:const|let|var)\s+([\w$]+)\s*=\s*(async\s*)?([(<])(?=[^;]*?=>))/g;

  const jobs = [];
  for (const match of code.matchAll(declaration)) {
    const [text, asyncFn, generator, fnName, fnOpen, arrowName, asyncArrow, arrowOpen] = match;
    const name = fnName ?? arrowName;
    const fail = (reason) => {
      throw new Error(`Cannot compile job '${name}' in ${filePath}: ${reason}. Fix it, or remove its 'export'.`);
    };

    const open = match.index + text.length - 1;
    const close = skipBrackets(code, open);
    const afterParams = code.slice(close);
    // `export const x = (1 + 2)` is a value, not a function.
    if (arrowName && arrowOpen === "(" && !/^\s*(:|=>)/.test(afterParams)) continue;

    if (asyncFn || asyncArrow || generator) fail("async and generator functions are not supported");
    if ((fnOpen ?? arrowOpen) === "<") fail("generic functions are not supported");
    if (!/^\w+$/.test(name)) fail("job names may only contain letters, digits and '_'");

    const params = parseParameters(code.slice(open + 1, close - 1), fail);
    if (params.length > MAX_ARITY) fail(`it has ${params.length} parameters (maximum ${MAX_ARITY})`);

    // Unannotated returns are assumed numeric; scriptc verifies that.
    const annotation = /^\s*:\s*([^{=;]*)/.exec(afterParams);
    const returnType = annotation ? annotation[1].trim() || "object" : "number";
    if (returnType !== "number" && returnType !== "void") {
      fail(`return type '${returnType}' is not supported (only 'number' and 'void' are)`);
    }

    jobs.push({ name, params, returnType, file: filePath });
  }
  return jobs;
}

/** Resolves a file or directory to the TypeScript files that declare jobs. */
function resolveJobFiles(inputPath) {
  const resolved = path.resolve(inputPath);
  const stat = fs.statSync(resolved, { throwIfNoEntry: false });
  if (!stat) throw new Error(`Job source path does not exist: ${resolved}`);
  if (!stat.isDirectory()) return [resolved];

  for (const name of ["jobs.ts", "workers.ts"]) {
    const candidate = path.join(resolved, name);
    if (fs.existsSync(candidate)) return [candidate];
  }
  const files = fs
    .readdirSync(resolved)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
    .sort()
    .map((name) => path.join(resolved, name));
  if (files.length === 0) throw new Error(`No .ts job files found in directory: ${resolved}`);
  return files;
}

/** Collects `files` plus everything they import through relative specifiers. */
function collectSources(files) {
  const sources = new Set();
  const visit = (file) => {
    if (sources.has(file)) return;
    sources.add(file);
    const code = stripComments(fs.readFileSync(file, "utf-8"));
    for (const [, specifier] of code.matchAll(/\b(?:from|import)\s*["'](\.[^"']+)["']/g)) {
      const base = path.resolve(path.dirname(file), specifier);
      const target = [base, `${base}.ts`, base.replace(/\.js$/, ".ts"), path.join(base, "index.ts")]
        .find((candidate) => fs.statSync(candidate, { throwIfNoEntry: false })?.isFile());
      if (target) visit(target); // otherwise scriptc reports the bad import
    }
  };
  files.forEach(visit);
  return [...sources];
}

function computeSourceHash(files, scriptcVersion) {
  const hash = crypto.createHash("sha256");
  hash.update(JSON.stringify([CACHE_VERSION, process.platform, process.arch, scriptcVersion]));
  for (const file of collectSources(files)) {
    const content = fs.readFileSync(file);
    hash.update(`\0${path.basename(file)}\0${content.length}\0`);
    hash.update(content);
  }
  return hash.digest("hex");
}

// ---------------------------------------------------------------------------
// Code generation
// ---------------------------------------------------------------------------

/**
 * scriptc only exports functions declared in the entry module itself, so
 * generate one that forwards to the user's files.
 */
function generateEntry(jobs, buildDir) {
  return jobs
    .map(({ name, params, returnType, file }) => {
      const relative = path.relative(buildDir, file).replaceAll("\\", "/");
      const list = params.map((_, i) => `a${i}`);
      const typed = list.map((param) => `${param}: number`).join(", ");
      const call = `job_${name}(${list.join(", ")})`;
      return (
        `import { ${name} as job_${name} } from ${JSON.stringify(relative)};\n` +
        `export function ${name}(${typed}): ${returnType} { ${returnType === "void" ? "" : "return "}${call}; }\n`
      );
    })
    .join("");
}

function manifestExports(jobs) {
  return jobs.map(({ name, params, returnType }) => ({
    name,
    symbol: `${JOB_PREFIX}${name}`,
    arity: params.length,
    params: params.map(() => "f64"),
    returns: returnType === "void" ? "void" : "f64",
  }));
}

function generateProfile(exports) {
  return {
    profile_format: 1,
    name: "native-threads-jobs",
    entry: "entry.ts",
    emission: "c",
    abi: {
      prefix: ABI_PREFIX,
      init_symbol: INIT_SYMBOL,
      sink_register_symbol: PANIC_SINK_SYMBOL,
      // Every job thread owns an independent runtime instance.
      localize_runtime: true,
      instance_per_thread: true,
    },
    exports: exports.map(({ name, symbol, params, returns }) => ({ export: name, symbol, params, returns })),
  };
}

// ---------------------------------------------------------------------------
// Toolchain
// ---------------------------------------------------------------------------

function getSharedLibExtension() {
  if (process.platform === "win32") return ".dll";
  if (process.platform === "darwin") return ".dylib";
  return ".so";
}

/** scriptc's runtime needs the GNU C library surface, not MSVC's. */
const windowsTarget = () =>
  `--target=${process.arch === "arm64" ? "aarch64" : "x86_64"}-w64-windows-gnu`;

/**
 * scriptc runs `clang` itself and has no option for extra flags. clang reads
 * this variable natively, and scriptc includes it in its cache keys.
 */
function toolchainEnv() {
  const flag = { win32: windowsTarget(), linux: "-fPIC" }[process.platform];
  if (!flag) return process.env;
  const inherited = process.env.CCC_OVERRIDE_OPTIONS ?? "#"; // '#' silences logging
  return { ...process.env, CCC_OVERRIDE_OPTIONS: `${inherited} +${flag}` };
}

function linkArguments(archive, output) {
  switch (process.platform) {
    case "win32":
      return [
        windowsTarget(), "-shared", "-static", "-o", output,
        "-Wl,--whole-archive", archive, "-Wl,--no-whole-archive",
        "-lwinpthread", "-ladvapi32", "-liphlpapi", "-lws2_32", "-luserenv", "-lbcrypt",
      ];
    case "darwin":
      return ["-dynamiclib", "-o", output, "-Wl,-all_load", archive, "-lm"];
    default:
      return ["-shared", "-fPIC", "-o", output, "-Wl,--whole-archive", archive, "-Wl,--no-whole-archive", "-lm"];
  }
}

function run(step, command, args, { env = process.env, verbose }) {
  try {
    execFileSync(command, args, { env, stdio: verbose ? "inherit" : "pipe", windowsHide: true });
  } catch (error) {
    if (error.code === "ENOENT") {
      const hint = process.platform === "win32" ? " and a MinGW-w64 toolchain" : "";
      throw new Error(`${step} failed: '${command}' was not found. Compiling jobs requires clang${hint} on PATH.`);
    }
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim();
    throw new Error(`${step} failed: ${output || error.message}`, { cause: error });
  }
}

function findScriptc() {
  const packagePath = require.resolve("scriptc/package.json");
  const { version, bin } = require(packagePath);
  return { version, cli: path.join(path.dirname(packagePath), bin.scriptc) };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

function readCachedBuild(manifestPath, hash) {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    const libraryPath = path.resolve(path.dirname(manifestPath), manifest.library);
    if (manifest.hash === hash && fs.existsSync(libraryPath)) return { libraryPath, manifest };
  } catch {
    // Missing or corrupt cache: rebuild.
  }
  return null;
}

/** Deletes libraries from earlier builds, skipping any that are still in use. */
function pruneLibraries(outputDir, keep) {
  const extension = getSharedLibExtension();
  for (const name of fs.readdirSync(outputDir)) {
    if (name === keep || !name.startsWith("jobs-") || !name.endsWith(extension)) continue;
    try {
      fs.unlinkSync(path.join(outputDir, name));
    } catch {
      // Windows locks loaded libraries; the next build retries.
    }
  }
}

function buildJobSharedLibrary(options = {}) {
  const { inputPath = "jobs.ts", outputDir = ".native-threads", force = false, verbose = false } = options;
  const log = verbose ? (message) => console.log(`[native-threads] ${message}`) : () => {};

  const outDir = path.resolve(outputDir);
  const manifestPath = path.join(outDir, MANIFEST_NAME);
  const files = resolveJobFiles(inputPath);
  const scriptc = findScriptc();
  const hash = computeSourceHash(files, scriptc.version);

  const cached = force ? null : readCachedBuild(manifestPath, hash);
  if (cached) {
    log(`Using cached job library: ${cached.libraryPath}`);
    return { ...cached, cached: true };
  }

  const jobs = files.flatMap(parseJobExports);
  if (jobs.length === 0) throw new Error(`No exported job functions found in ${files.join(", ")}`);
  const duplicate = jobs.find((job, i) => jobs.findIndex(({ name }) => name === job.name) !== i);
  if (duplicate) throw new Error(`Job '${duplicate.name}' is exported more than once (again in ${duplicate.file})`);

  log(`Compiling ${jobs.length} job(s) from ${files.join(", ")}`);
  fs.mkdirSync(outDir, { recursive: true });
  // A private directory per build keeps concurrent processes independent; the
  // finished files are then published with atomic renames.
  const buildDir = fs.mkdtempSync(path.join(outDir, "build-"));
  try {
    const exports = manifestExports(jobs);
    const extension = getSharedLibExtension();
    const unique = force ? `-${Date.now().toString(36)}` : "";
    const libraryName = `jobs-${hash.slice(0, 16)}${unique}${extension}`;

    const profile = path.join(buildDir, "profile.json");
    const archive = path.join(buildDir, "jobs.a");
    const library = path.join(buildDir, libraryName);
    fs.writeFileSync(path.join(buildDir, "entry.ts"), generateEntry(jobs, buildDir));
    fs.writeFileSync(profile, JSON.stringify(generateProfile(exports), null, 2));

    run("scriptc job compilation", "clang", ["--version"], { verbose: false });
    run("scriptc job compilation", process.execPath,
      [scriptc.cli, "build", "--lib", "--profile", profile, "-o", archive],
      { env: toolchainEnv(), verbose });
    run("Linking the job library", "clang", linkArguments(archive, library), { verbose });

    const manifest = {
      library: `./${libraryName}`,
      init_symbol: INIT_SYMBOL,
      panic_sink_symbol: PANIC_SINK_SYMBOL,
      hash,
      exports,
    };
    const stagedManifest = path.join(buildDir, MANIFEST_NAME);
    fs.writeFileSync(stagedManifest, `${JSON.stringify(manifest, null, 2)}\n`);

    const libraryPath = path.join(outDir, libraryName);
    // Same name means same content, possibly already loaded (and so locked).
    if (!fs.existsSync(libraryPath)) fs.renameSync(library, libraryPath);
    fs.renameSync(stagedManifest, manifestPath);
    pruneLibraries(outDir, libraryName);

    log(`Built ${libraryPath}`);
    return { libraryPath, manifest, cached: false };
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

module.exports = { MANIFEST_NAME, buildJobSharedLibrary, parseJobExports };
