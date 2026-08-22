"use strict";

const fs = require("fs");
const path = require("path");

let addon;
try {
  addon = require("./build/Release/threaded.node");
} catch (e) {
  try {
    addon = require("./build/Debug/threaded.node");
  } catch {
    throw new Error(
      `Failed to load threaded.node native addon. Please ensure the addon is built: ${e.message}`
    );
  }
}

const {
  buildJobSharedLibrary,
  resolveJobFiles,
  getSharedLibExtension,
} = require("./src/job_compiler");

let isJobsLoaded = false;

function findDefaultJobSource() {
  const candidates = [
    path.join(process.cwd(), ".threaded", "jobs.manifest.json"),
    path.join(process.cwd(), "jobs.ts"),
    path.join(process.cwd(), "workers.ts"),
    path.join(process.cwd(), "src", "jobs.ts"),
    path.join(__dirname, ".threaded", "jobs.manifest.json"),
    path.join(__dirname, "example", "complex", "jobs.ts"),
    path.join(__dirname, "example", "complex", "workers.ts"),
    path.join(__dirname, "example", "simple", "jobs.ts"),
    path.join(__dirname, "example", "simple", "workers.ts"),
  ];

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return null;
}

function loadJobs(jobPathOrManifest, options = {}) {
  let target = jobPathOrManifest;
  if (!target) {
    target = findDefaultJobSource();
    if (!target) {
      throw new Error(
        "loadJobs(): No job source specified and default jobs.ts / .threaded/jobs.manifest.json not found"
      );
    }
  }

  // Case 1: Target is an object representing manifest
  if (typeof target === "object" && target !== null && Array.isArray(target.exports)) {
    const libPath = options.libraryPath || target.library;
    if (!libPath) {
      throw new Error("loadJobs(): manifest object must specify a library path");
    }
    const resolvedLib = path.resolve(process.cwd(), libPath);
    addon.loadJobs(resolvedLib, target);
    isJobsLoaded = true;
    return true;
  }

  if (typeof target !== "string") {
    throw new Error("loadJobs(jobPathOrManifest, options): argument must be a string or manifest object");
  }

  const resolved = path.resolve(process.cwd(), target);

  // Case 2: Target is a .json manifest
  if (resolved.endsWith(".json")) {
    if (!fs.existsSync(resolved)) {
      throw new Error(`loadJobs(): manifest file does not exist: ${resolved}`);
    }
    const manifest = JSON.parse(fs.readFileSync(resolved, "utf-8"));
    const dir = path.dirname(resolved);
    const libPath = path.resolve(dir, manifest.library);
    addon.loadJobs(libPath, manifest);
    isJobsLoaded = true;
    return true;
  }

  // Case 3: Target is already a compiled shared library (.so / .dll / .dylib)
  const ext = path.extname(resolved).toLowerCase();
  if (ext === ".dll" || ext === ".so" || ext === ".dylib") {
    if (!fs.existsSync(resolved)) {
      throw new Error(`loadJobs(): library file does not exist: ${resolved}`);
    }
    const companionManifest = path.join(
      path.dirname(resolved),
      `${path.basename(resolved, ext)}.manifest.json`
    );
    let manifest;
    if (fs.existsSync(companionManifest)) {
      manifest = JSON.parse(fs.readFileSync(companionManifest, "utf-8"));
    } else {
      throw new Error(
        `loadJobs(): companion manifest '${companionManifest}' not found for '${resolved}'`
      );
    }
    addon.loadJobs(resolved, manifest);
    isJobsLoaded = true;
    return true;
  }

  // Case 4: Target is a TypeScript file or directory -> Auto-build into .threaded and load
  const outputDir = options.outputDir || path.join(path.dirname(resolved), ".threaded");
  const { libraryPath, manifest } = buildJobSharedLibrary({
    inputPath: resolved,
    outputDir,
    force: options.force || false,
    verbose: options.verbose || false,
  });

  addon.loadJobs(libraryPath, manifest);
  isJobsLoaded = true;
  return true;
}

function unloadJobs() {
  addon.unloadJobs();
  isJobsLoaded = false;
}

function ensureAutoLoaded() {
  if (!isJobsLoaded && addon.getJobNames().length === 0) {
    const def = findDefaultJobSource();
    if (def) {
      try {
        loadJobs(def);
      } catch {
        // Ignore automatic fallback error
      }
    }
  }
}

function spawnJob(jobName, ...args) {
  ensureAutoLoaded();
  return addon.spawnJob(jobName, ...args);
}

function spawn(target, ...args) {
  if (typeof target === "string") {
    return spawnJob(target, ...args);
  }
  return addon.spawn(target, ...args);
}

function getJobNames() {
  ensureAutoLoaded();
  return addon.getJobNames();
}

function getJobInfo() {
  ensureAutoLoaded();
  return addon.getJobInfo();
}

const join = addon.join;
const threadResult = addon.threadResult;

const SharedInt = addon.SharedInt;
const SharedArrayBuffer = addon.SharedArrayBuffer;
const SharedString = addon.SharedString;
const SharedMutex = addon.SharedMutex;

const RWLock = addon.RWLock;
const Semaphore = addon.Semaphore;
const RecursiveMutex = addon.RecursiveMutex;
const SpinLock = addon.SpinLock;

// Grouped namespace exports
const jobs = {
  load: loadJobs,
  unload: unloadJobs,
  spawn: spawnJob,
  names: getJobNames,
  info: getJobInfo,
  build: buildJobSharedLibrary,
};

const sync = {
  SharedMutex,
  Mutex: SharedMutex,
  RWLock,
  Semaphore,
  RecursiveMutex,
  SpinLock,
};

const shared = {
  SharedInt,
  Int: SharedInt,
  SharedArrayBuffer,
  Buffer: SharedArrayBuffer,
  SharedString,
  String: SharedString,
  SharedMutex,
  Mutex: SharedMutex,
};

const threads = {
  spawn,
  spawnJob,
  join,
  result: threadResult,
  threadResult,
};

module.exports = {
  // Primary thread & job APIs
  spawn,
  join,
  threadResult,
  loadJobs,
  unloadJobs,
  spawnJob,
  getJobNames,
  getJobInfo,
  buildJobSharedLibrary,

  // Shared Data Types
  SharedInt,
  SharedArrayBuffer,
  SharedString,
  SharedMutex,

  // Synchronization Primitives
  RWLock,
  Semaphore,
  RecursiveMutex,
  SpinLock,

  // Grouped namespaces
  jobs,
  sync,
  shared,
  threads,
};
