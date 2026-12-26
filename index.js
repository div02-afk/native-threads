"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { MANIFEST_NAME, buildJobSharedLibrary } = require("./src/job_compiler");

function loadAddon() {
  try {
    return require("./build/Release/native_threads.node");
  } catch (releaseError) {
    try {
      return require("./build/Debug/native_threads.node");
    } catch {
      throw new Error(
        `Failed to load the native_threads.node addon. Run 'npm run build' to compile it: ${releaseError.message}`,
        { cause: releaseError }
      );
    }
  }
}

const {
  getJobInfo: nativeJobInfo,
  getJobNames: nativeJobNames,
  loadJobs: nativeLoad,
  spawn: nativeSpawn,
  unloadJobs: nativeUnload,
  join,
  threadResult,
  SharedInt,
  SharedArrayBuffer,
  SharedString,
  SharedMutex,
  RWLock,
  Semaphore,
  RecursiveMutex,
  SpinLock,
} = loadAddon();

// ---------------------------------------------------------------------------
// Job loading
// ---------------------------------------------------------------------------

// Cleared by the first explicit load or unload.
let autoLoad = true;

function findDefaultJobSource() {
  // Sources come first so edits are never masked by an older build.
  return ["jobs.ts", "workers.ts", "src/jobs.ts", `.native-threads/${MANIFEST_NAME}`]
    .map((candidate) => path.resolve(candidate))
    .find((candidate) => fs.existsSync(candidate));
}

const readManifest = (file) => JSON.parse(fs.readFileSync(file, "utf-8"));

/** Finds the manifest describing a prebuilt library that was passed by path. */
function findCompanionManifest(libraryPath) {
  const dir = path.dirname(libraryPath);
  const own = path.join(dir, `${path.parse(libraryPath).name}.manifest.json`);
  if (fs.existsSync(own)) return readManifest(own);

  const shared = path.join(dir, MANIFEST_NAME);
  if (fs.existsSync(shared)) {
    const manifest = readManifest(shared);
    if (path.resolve(dir, manifest.library) === libraryPath) return manifest;
  }
  throw new Error(`loadJobs(): no manifest found for '${libraryPath}' (expected '${own}')`);
}

function resolveJobLibrary(target, options) {
  if (Array.isArray(target?.exports)) {
    const library = options.libraryPath || target.library;
    if (!library) throw new Error("loadJobs(): manifest object must specify a library path");
    return { libraryPath: path.resolve(library), manifest: target };
  }
  if (typeof target !== "string") {
    throw new TypeError("loadJobs(jobPathOrManifest, options): expected a path or manifest object");
  }

  const resolved = path.resolve(target);
  if (!fs.existsSync(resolved)) throw new Error(`loadJobs(): path does not exist: ${resolved}`);

  switch (path.extname(resolved).toLowerCase()) {
    case ".json": {
      const manifest = readManifest(resolved);
      return { libraryPath: path.resolve(path.dirname(resolved), manifest.library), manifest };
    }
    case ".dll":
    case ".so":
    case ".dylib":
      return { libraryPath: resolved, manifest: findCompanionManifest(resolved) };
    default: {
      const sourceDir = fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);
      return buildJobSharedLibrary({
        inputPath: resolved,
        outputDir: options.outputDir || path.join(sourceDir, ".native-threads"),
        force: options.force,
        verbose: options.verbose,
      });
    }
  }
}

function loadJobs(jobPathOrManifest, options = {}) {
  const target = jobPathOrManifest || findDefaultJobSource();
  if (!target) {
    throw new Error(
      "loadJobs(): no job source given, and none of jobs.ts, workers.ts or src/jobs.ts exist in the working directory"
    );
  }
  const { libraryPath, manifest } = resolveJobLibrary(target, options);
  nativeLoad(libraryPath, manifest);
  autoLoad = false;
  return true;
}

function unloadJobs() {
  nativeUnload();
  autoLoad = false;
}

function ensureJobsLoaded() {
  if (!autoLoad) return;
  const source = findDefaultJobSource();
  if (source) loadJobs(source);
}

function getJobNames() {
  ensureJobsLoaded();
  return nativeJobNames();
}

function getJobInfo() {
  ensureJobsLoaded();
  return nativeJobInfo();
}

function spawn(jobName, ...args) {
  if (typeof jobName !== "string") {
    throw new TypeError("spawn(jobName, ...args): jobName must be a string");
  }
  ensureJobsLoaded();
  return args.length === 1 && Array.isArray(args[0])
    ? nativeSpawn(jobName, ...args[0])
    : nativeSpawn(jobName, ...args);
}

// ---------------------------------------------------------------------------
// Exports (keep in sync with index.mjs and index.d.ts)
// ---------------------------------------------------------------------------

module.exports = {
  // Threads and jobs
  spawn,
  join,
  threadResult,
  loadJobs,
  unloadJobs,
  getJobNames,
  getJobInfo,
  buildJobSharedLibrary,

  // Shared data types
  SharedInt,
  SharedArrayBuffer,
  SharedString,

  // Synchronization primitives
  SharedMutex,
  RWLock,
  Semaphore,
  RecursiveMutex,
  SpinLock,

  // Grouped namespaces
  jobs: {
    load: loadJobs,
    unload: unloadJobs,
    spawn,
    names: getJobNames,
    info: getJobInfo,
    build: buildJobSharedLibrary,
  },
  threads: { spawn, join, result: threadResult, threadResult },
  shared: {
    SharedInt,
    Int: SharedInt,
    SharedArrayBuffer,
    Buffer: SharedArrayBuffer,
    SharedString,
    String: SharedString,
    SharedMutex,
    Mutex: SharedMutex,
  },
  sync: { SharedMutex, Mutex: SharedMutex, RWLock, Semaphore, RecursiveMutex, SpinLock },
};
