import cjs from "./index.js";

export const {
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
} = cjs;

export default cjs;
