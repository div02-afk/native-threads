"use strict";

// Compiles exported TypeScript functions into a shared library:
//
//   *.ts --(scriptc)--> static archive --(clang or zig)--> .so / .dylib / .dll
//
// Users install scriptc themselves, as it is large and only needed when there is
// something to compile. It is deliberately not declared as an optional peer
// dependency: npm would then install it even with --omit=dev.
//
// The output directory holds `jobs-<hash>.<ext>` and `jobs.manifest.json`.
// Naming libraries by content hash matters: every platform loader returns the
// already-loaded image when asked for the same path again, so an edited library
// is only picked up by a running process if its path changes too.

const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { renameUndefinedSymbols } = require("./coff");

// Bump when the generated code or manifest changes incompatibly.
const CACHE_VERSION = 5;
// Mirrors kMaxJobArity in src/job_registry.h.
const MAX_ARITY = 16;

const MANIFEST_NAME = "jobs.manifest.json";
const ABI_PREFIX = "native_threads_";
const JOB_PREFIX = "native_threads_job_";
const INIT_SYMBOL = "native_threads_jobs_init";
const PANIC_SINK_SYMBOL = "native_threads_jobs_set_panic_sink";
const CALLBACK_SYMBOL = "native_threads_jobs_register_callback";
const MAP_VIEW_SYMBOL = "native_threads_jobs_map_view";

// Job files import shared types from this package. scriptc cannot compile the
// addon, so inside a job that import means job_runtime.ts instead.
const PACKAGE_NAME = require("../package.json").name;
const RUNTIME_SOURCE = path.join(__dirname, "job_runtime.ts");
// C support for it, linked into the final library.
const VIEWS_SOURCE = path.join(__dirname, "job_views.c");
// Other minor versions of scriptc may change what this file relies on.
const SCRIPTC_VERSION = "0.6";
// Mirrors kParameterTypes in src/shared_state.h.
const SHARED_TYPES = [
  "SharedInt", "SharedArrayBuffer", "SharedString", "SharedMutex",
  "RWLock", "Semaphore", "RecursiveMutex", "SpinLock",
];
// The host functions declared in job_runtime.ts and implemented in job_bridge.cpp.
const CALLBACKS = [
  { name: "native_threads_operation", params: ["f64", "u32", "f64", "f64"], returns: "f64" },
  { name: "native_threads_read", params: ["f64", "f64", "bytes"], returns: "f64" },
  { name: "native_threads_write", params: ["f64", "f64", "bytes"], returns: "f64" },
  { name: "native_threads_set_text", params: ["f64", "string"], returns: "f64" },
];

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

/** Maps the local names of shared types imported from this package to their real names. */
function importedSharedTypes(code) {
  const types = new Map();
  for (const [, names, , specifier] of code.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}\s*from\s*(["'])([^"']+)\2/g)) {
    if (specifier !== PACKAGE_NAME) continue;
    for (const name of names.split(",")) {
      const [, imported, local = imported] = /^\s*(?:type\s+)?(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(name) ?? [];
      if (SHARED_TYPES.includes(imported)) types.set(local, imported);
    }
  }
  return types;
}

/** Returns the type of each parameter: "number" or the name of a shared type. */
function parseParameters(source, sharedTypes, fail) {
  if (!source.trim()) return [];
  const params = source.split(",").map((param) => param.trim());
  if (params.at(-1) === "") params.pop(); // trailing comma

  return params.map((param) => {
    const [, name, type] = /^([\w$]+)\s*(?::\s*((?:[^=]|=>)+))?$/.exec(param) ?? [];
    if (!name) {
      fail(`parameter '${param}' is not supported (no optional, default, rest or destructured parameters)`);
    }
    const typeName = type?.trim() ?? "number";
    if (typeName === "number") return typeName;
    if (sharedTypes.has(typeName)) return sharedTypes.get(typeName);
    const hint = SHARED_TYPES.includes(typeName)
      ? `import it with: import type { ${typeName} } from "${PACKAGE_NAME}"`
      : `use 'number' or a shared type imported from "${PACKAGE_NAME}"`;
    return fail(`parameter '${name}' has unsupported type '${typeName}' (${hint})`);
  });
}

/** Extracts the signature of every exported function in a TypeScript file. */
function parseJobExports(filePath) {
  const source = fs.readFileSync(filePath, "utf-8");
  const sharedTypes = importedSharedTypes(stripComments(source));
  const code = stripCommentsAndStrings(source);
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

    const params = parseParameters(code.slice(open + 1, close - 1), sharedTypes, fail);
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

function computeSourceHash(sources, scriptcVersion) {
  const hash = crypto.createHash("sha256");
  hash.update(JSON.stringify([CACHE_VERSION, process.platform, process.arch, scriptcVersion]));
  for (const file of [...sources, RUNTIME_SOURCE, VIEWS_SOURCE]) {
    const content = fs.readFileSync(file);
    hash.update(`\0${path.basename(file)}\0${content.length}\0`);
    hash.update(content);
  }
  return hash.digest("hex");
}

// ---------------------------------------------------------------------------
// Code generation
// ---------------------------------------------------------------------------

/** Points imports of this package at `runtimePath`, leaving line numbers unchanged. */
function redirectPackageImports(code, runtimePath) {
  return code.replace(STRING_OR_COMMENT, (token, string, offset) => {
    if (string?.slice(1, -1) !== PACKAGE_NAME) return token;
    const isImport = /\b(?:from|import)\s*$/.test(code.slice(Math.max(0, offset - 32), offset));
    return isImport ? JSON.stringify(runtimePath) : token;
  });
}

const importPath = (fromDir, file) => {
  const relative = path.relative(fromDir, file).replaceAll("\\", "/");
  return relative.startsWith(".") ? relative : `./${relative}`;
};

function commonDirectory(files) {
  let dir = path.dirname(files[0]);
  while (files.some((file) => path.relative(dir, file).startsWith(".."))) dir = path.dirname(dir);
  return dir;
}

/**
 * If any source uses this package, copies all of them into the build directory
 * with that import redirected to the job runtime. Returns null otherwise.
 */
function stageSources(sources, buildDir) {
  const runtime = path.join(buildDir, "native-threads-runtime.ts");
  const root = commonDirectory(sources);
  const stagedRoot = path.join(buildDir, "src");
  const locate = (file) => path.join(stagedRoot, path.relative(root, file));

  let usesRuntime = false;
  const staged = sources.map((file) => {
    const target = locate(file);
    const code = fs.readFileSync(file, "utf-8");
    const redirected = redirectPackageImports(code, importPath(path.dirname(target), runtime));
    usesRuntime ||= redirected !== code;
    return [target, redirected];
  });
  if (!usesRuntime) return null;

  for (const [target, code] of staged) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, code);
  }
  fs.copyFileSync(RUNTIME_SOURCE, runtime);
  return { runtime, root, stagedRoot, locate };
}

/** Makes compiler output name what the user wrote rather than the staged copies. */
function unstagePaths(text, { root, stagedRoot }) {
  const slashes = (file) => file.replaceAll("\\", "/");
  for (const staged of [stagedRoot, fs.realpathSync(stagedRoot)]) {
    text = text.replaceAll(staged, root).replaceAll(slashes(staged), slashes(root));
  }
  return text.replace(/"[^"\n]*\/native-threads-runtime(?:\.ts)?"/g, JSON.stringify(PACKAGE_NAME));
}

/**
 * scriptc only exports functions declared in the entry module itself, so
 * generate one that forwards to the user's files.
 */
function generateEntry(jobs, buildDir, staged) {
  const usedTypes = new Set(jobs.flatMap(({ params }) => params).filter((type) => type !== "number"));
  const runtimeImports = [...usedTypes].map(
    (type) => `import { ${type} as type_${type} } from ${JSON.stringify(importPath(buildDir, staged.runtime))};\n`
  );
  const forwarders = jobs.map(({ name, params, returnType, file }) => {
    const source = importPath(buildDir, staged ? staged.locate(file) : file);
    const typed = params.map((_, i) => `a${i}: number`).join(", ");
    const args = params.map((type, i) => (type === "number" ? `a${i}` : `type_${type}.fromHandle(a${i})`));
    const call = `job_${name}(${args.join(", ")})`;
    return (
      `import { ${name} as job_${name} } from ${JSON.stringify(source)};\n` +
      `export function ${name}(${typed}): ${returnType} { ${returnType === "void" ? "" : "return "}${call}; }\n`
    );
  });
  return [...runtimeImports, ...forwarders].join("");
}

function manifestExports(jobs) {
  return jobs.map(({ name, params, returnType }) => ({
    name,
    symbol: `${JOB_PREFIX}${name}`,
    arity: params.length,
    params: params.map((type) => (type === "number" ? "f64" : type)),
    returns: returnType === "void" ? "void" : "f64",
  }));
}

function generateProfile(exports, usesRuntime) {
  return {
    profile_format: 1,
    name: "native-threads-jobs",
    entry: "entry.ts",
    emission: "llvm",
    abi: {
      prefix: ABI_PREFIX,
      init_symbol: INIT_SYMBOL,
      sink_register_symbol: PANIC_SINK_SYMBOL,
      ...(usesRuntime && { callback_register_symbol: CALLBACK_SYMBOL }),
      // Every job thread owns an independent runtime instance.
      localize_runtime: true,
      instance_per_thread: true,
    },
    // Shared objects cross the boundary as numeric handles.
    exports: exports.map(({ name, symbol, params, returns }) => ({
      export: name, symbol, params: params.map(() => "f64"), returns,
    })),
    ...(usesRuntime && { callbacks: CALLBACKS }),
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

// scriptc needs these too. zig comes with everything it takes to build for Windows.
const LINKER = process.platform === "win32"
  ? { command: "zig", args: ["cc"], version: ["version"], install: "zig (https://ziglang.org/download/)" }
  : { command: "clang", args: [], version: ["--version"], install: "clang" };

/** `usesRuntime` links job_views.c in, between the archive and its memory allocator. */
function linkLibrary(archive, output, usesRuntime, verbose) {
  const views = usesRuntime ? [VIEWS_SOURCE] : [];
  // The whole archive, to export the jobs, but without the sections they don't use:
  // most of scriptc's runtime, except on Windows, where it is a single section.
  const wholeArchive = ["-Wl,--whole-archive", archive, "-Wl,--no-whole-archive", "-Wl,--gc-sections"];
  let args;
  switch (process.platform) {
    case "win32":
      if (usesRuntime) {
        const contents = fs.readFileSync(archive);
        renameUndefinedSymbols(contents, { calloc: "nt_alloc", free: "nt_free" });
        fs.writeFileSync(archive, contents);
      }
      args = [
        "-target", "x86_64-windows-gnu", "-shared", ...views, ...wholeArchive,
        "-ladvapi32", "-liphlpapi", "-lws2_32", "-luserenv", "-lbcrypt",
      ];
      break;
    case "darwin":
      args = ["-dynamiclib", ...views, "-Wl,-all_load", archive, "-Wl,-dead_strip", "-lm"];
      break;
    default:
      if (usesRuntime) views.push("-Wl,--wrap=calloc,--wrap=free");
      args = ["-shared", "-fPIC", ...views, ...wholeArchive, "-lm"];
  }
  run("Linking the job library", LINKER.command, [...LINKER.args, "-O2", "-o", output, ...args], { verbose });
}

function run(step, command, args, { verbose, rewriteOutput = (text) => text }) {
  try {
    execFileSync(command, args, { stdio: verbose ? "inherit" : "pipe", windowsHide: true });
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`${step} failed: '${command}' was not found. Compiling jobs requires ${LINKER.install} on PATH.`);
    }
    const output = rewriteOutput(`${error.stdout ?? ""}${error.stderr ?? ""}`.trim());
    throw new Error(`${step} failed: ${output || error.message}`, { cause: error });
  }
}

/** Finds the scriptc installed for the jobs, the application or this package, or returns null. */
function findScriptc(sourceDir) {
  for (const dir of [sourceDir, process.cwd(), __dirname]) {
    let packagePath;
    try {
      packagePath = createRequire(path.join(dir, "jobs.js")).resolve("scriptc/package.json");
    } catch {
      continue;
    }
    const { version, bin } = JSON.parse(fs.readFileSync(packagePath, "utf-8"));
    return { version, cli: path.join(path.dirname(packagePath), bin.scriptc) };
  }
  return null;
}

function checkScriptc(scriptc, manifestPath) {
  const install = `Install it with: npm install --save-dev scriptc@${SCRIPTC_VERSION}`;
  if (!scriptc) {
    const reason = fs.existsSync(manifestPath)
      ? `The jobs changed since ${manifestPath} was built, or it was built for another platform`
      : "The jobs have not been compiled yet";
    throw new Error(`${reason}, and compiling them requires 'scriptc', which is not installed. ${install}`);
  }
  if (!scriptc.version.startsWith(`${SCRIPTC_VERSION}.`)) {
    throw new Error(`scriptc ${scriptc.version} is not supported. ${install}`);
  }
}

/**
 * Runs scriptc, which puts its executable in place the first time. If several
 * processes do that at once, each replaces the executable of the others. Windows
 * refuses while it is running. Elsewhere, whoever is running it may then fail to
 * find it. Either way, trying again works.
 */
function runScriptc(step, { cli }, args, options) {
  const executable = path.join(path.dirname(cli), "bin", "scriptc.exe"); // on every platform
  const identify = () => {
    const stat = fs.statSync(executable, { throwIfNoEntry: false });
    return stat && `${stat.ino} ${stat.ctimeMs}`;
  };
  for (let attempt = 1; ; attempt++) {
    let before = identify();
    try {
      if (!before) {
        run("Setting up scriptc", process.execPath, [cli, "--version"], { verbose: false });
        before = identify();
      }
      run(step, process.execPath, [cli, ...args], options);
      return;
    } catch (error) {
      const raced = identify() !== before || (!before && /\b(EPERM|EACCES|EBUSY)\b/.test(error.message));
      if (attempt === 10 || !raced) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 * attempt);
    }
  }
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

/** Without scriptc, trusts a library built by any version from the same sources. */
function readCachedBuild(manifestPath, sources, scriptc) {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    const libraryPath = path.resolve(path.dirname(manifestPath), manifest.library);
    const hash = computeSourceHash(sources, scriptc?.version ?? manifest.scriptc);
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
  const sources = collectSources(files);
  const scriptc = findScriptc(path.dirname(files[0]));

  const cached = force ? null : readCachedBuild(manifestPath, sources, scriptc);
  if (cached) {
    log(`Using cached job library: ${cached.libraryPath}`);
    return { ...cached, cached: true };
  }

  checkScriptc(scriptc, manifestPath);
  const jobs = files.flatMap(parseJobExports);
  if (jobs.length === 0) throw new Error(`No exported job functions found in ${files.join(", ")}`);
  const duplicate = jobs.find((job, i) => jobs.findIndex(({ name }) => name === job.name) !== i);
  if (duplicate) throw new Error(`Job '${duplicate.name}' is exported more than once (again in ${duplicate.file})`);

  log(`Compiling ${jobs.length} job(s) from ${files.join(", ")}`);
  fs.mkdirSync(outDir, { recursive: true });
  // A private directory per build keeps concurrent processes independent; the
  // finished files are then published with atomic renames.
  const buildDir = fs.mkdtempSync(path.join(outDir, "build-"));
  // scriptc puts deeply nested files next to the archive, which could exceed the
  // length limit of Windows paths inside the project.
  const archiveDir = fs.mkdtempSync(path.join(os.tmpdir(), "nt-"));
  try {
    const hash = computeSourceHash(sources, scriptc.version);
    const exports = manifestExports(jobs);
    const extension = getSharedLibExtension();
    const unique = force ? `-${Date.now().toString(36)}` : "";
    const libraryName = `jobs-${hash.slice(0, 16)}${unique}${extension}`;

    const profile = path.join(buildDir, "profile.json");
    const archive = path.join(archiveDir, "jobs.a");
    const library = path.join(buildDir, libraryName);
    const staged = stageSources(sources, buildDir);
    fs.writeFileSync(path.join(buildDir, "entry.ts"), generateEntry(jobs, buildDir, staged));
    fs.writeFileSync(profile, JSON.stringify(generateProfile(exports, staged !== null), null, 2));

    const rewriteOutput = (text) => (staged ? unstagePaths(text, staged) : text);
    run("scriptc job compilation", LINKER.command, LINKER.version, { verbose: false });
    runScriptc("scriptc job compilation", scriptc,
      ["build", "--lib", "--profile", profile, "-o", archive], { verbose, rewriteOutput });
    linkLibrary(archive, library, staged !== null, verbose);

    const manifest = {
      library: `./${libraryName}`,
      init_symbol: INIT_SYMBOL,
      panic_sink_symbol: PANIC_SINK_SYMBOL,
      ...(staged && { callback_register_symbol: CALLBACK_SYMBOL, map_view_symbol: MAP_VIEW_SYMBOL }),
      scriptc: scriptc.version,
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
    fs.rmSync(archiveDir, { recursive: true, force: true });
  }
}

module.exports = { MANIFEST_NAME, buildJobSharedLibrary, parseJobExports };
