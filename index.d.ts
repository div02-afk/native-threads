/// <reference types="node" />

/**
 * native-threads: High-performance Node.js Native Multithreading Addon with JIT Job Compilation
 */

export type ThreadHandle = {
  readonly __brand: unique symbol;
};

export type SharedData = SharedInt | SharedArrayBuffer | SharedString;

export interface JobMetadata {
  arity: number;
}

export interface LoadJobsOptions {
  /**
   * Directory where compiled artifacts (.dll/.so/.dylib, manifest, cache) will be stored.
  * Default: '.native-threads' in job source directory or cwd.
   */
  outputDir?: string;

  /**
   * Force recompilation even if source files have not changed.
   * Default: false.
   */
  force?: boolean;

  /**
   * Verbose logging for build steps.
   * Default: false.
   */
  verbose?: boolean;

  /**
   * Custom path to shared library binary (for object manifest usage).
   */
  libraryPath?: string;
}

export interface JobManifest {
  library: string;
  init_symbol?: string;
  hash?: string;
  exports: Array<{
    name: string;
    symbol: string;
    arity: number;
    params?: string[];
    returns?: string;
  }>;
}

// ============================================================================
// Shared Data Types
// ============================================================================

export class SharedInt {
  constructor(initialValue?: number);
  get(): number;
  set(value: number): void;
  add(delta: number): number;
}

export class SharedArrayBuffer {
  constructor(size: number);
  readonly byteLength: number;
  write(offset: number, data: Uint8Array | Buffer, length?: number): number;
  read(offset: number, length: number): Buffer;
}

export class SharedString {
  constructor(initialText?: string);
  get(): string;
  set(value: string): void;
}

// ============================================================================
// Synchronization Primitives
// ============================================================================

export class SharedMutex {
  constructor();
  lock(): void;
  tryLock(): boolean;
  unlock(): void;
}

export class RWLock {
  constructor();
  readLock(): void;
  tryReadLock(): boolean;
  readUnlock(): void;
  writeLock(): void;
  tryWriteLock(): boolean;
  writeUnlock(): void;
}

export class Semaphore {
  constructor(initialPermits?: number);
  readonly count: number;
  acquire(): void;
  tryAcquire(): boolean;
  release(permits?: number): void;
}

export class RecursiveMutex {
  constructor();
  lock(): void;
  tryLock(): boolean;
  unlock(): void;
}

export class SpinLock {
  constructor();
  lock(): void;
  tryLock(): boolean;
  unlock(): void;
}

// ============================================================================
// Core Thread & Job APIs
// ============================================================================

/**
 * Spawns a native OS thread.
 * - When passed a job name string, runs the compiled TypeScript job function in parallel.
 * - When passed shared data / mutex, spawns a thread attached to shared memory.
 */
export function spawn(jobName: string, ...args: number[]): ThreadHandle;
export function spawn(data?: SharedData, mutex?: SharedMutex): ThreadHandle;

/**
 * Spawns a native OS thread running a compiled TypeScript job function.
 */
export function spawnJob(jobName: string, ...args: number[]): ThreadHandle;

/**
 * Asynchronously waits for the specified thread handles to finish execution.
 */
export function join(handles: (ThreadHandle | null | undefined)[]): Promise<void>;

/**
 * Retrieves the numeric return value of a completed thread handle.
 */
export function threadResult(handle: ThreadHandle): number | undefined;

/**
 * Loads TypeScript job functions dynamically.
 *
 * - If a .ts file or directory path is passed, automatically checks for changes,
  *   compiles into a shared library (.dll / .so) inside outputDir (.native-threads), and loads it.
 * - If a .json manifest path is passed, loads the referenced shared library.
 * - If a .so / .dll / .dylib path is passed, loads the library with its companion manifest.
 */
export function loadJobs(
  jobPathOrManifest?: string | JobManifest,
  options?: LoadJobsOptions
): boolean;

/**
 * Unloads the currently active job shared library.
 */
export function unloadJobs(): void;

/**
 * Returns a list of all registered job function names.
 */
export function getJobNames(): string[];

/**
 * Returns metadata dictionary (such as arity) for all registered job functions.
 */
export function getJobInfo(): Record<string, JobMetadata>;

/**
 * Compiles a TypeScript job source into a shared library without loading.
 */
export function buildJobSharedLibrary(options?: LoadJobsOptions & { inputPath?: string }): {
  libraryPath: string;
  manifest: JobManifest;
  cached: boolean;
};

// ============================================================================
// Grouped Namespaces
// ============================================================================

export namespace jobs {
  export const load: typeof loadJobs;
  export const unload: typeof unloadJobs;
  export const spawn: typeof spawnJob;
  export const names: typeof getJobNames;
  export const info: typeof getJobInfo;
  export const build: typeof buildJobSharedLibrary;
}

export namespace sync {
  export const SharedMutex: typeof import("native-threads").SharedMutex | (new () => SharedMutex);
  export const Mutex: typeof SharedMutex;
  export const RWLock: new () => import("native-threads").RWLock;
  export const Semaphore: new (initialPermits?: number) => import("native-threads").Semaphore;
  export const RecursiveMutex: new () => import("native-threads").RecursiveMutex;
  export const SpinLock: new () => import("native-threads").SpinLock;
}

export namespace shared {
  export const SharedInt: new (initialValue?: number) => import("native-threads").SharedInt;
  export const Int: typeof SharedInt;
  export const SharedArrayBuffer: new (size: number) => import("native-threads").SharedArrayBuffer;
  export const Buffer: typeof SharedArrayBuffer;
  export const SharedString: new (initialText?: string) => import("native-threads").SharedString;
  export const String: typeof SharedString;
  export const SharedMutex: new () => import("native-threads").SharedMutex;
  export const Mutex: typeof SharedMutex;
}

export namespace threads {
  export const spawn: typeof import("native-threads").spawn;
  export const spawnJob: typeof import("native-threads").spawnJob;
  export const join: typeof import("native-threads").join;
  export const result: typeof import("native-threads").threadResult;
  export const threadResult: typeof import("native-threads").threadResult;
}

declare const nativeThreads: {
  spawn: typeof spawn;
  spawnJob: typeof spawnJob;
  join: typeof join;
  threadResult: typeof threadResult;
  loadJobs: typeof loadJobs;
  unloadJobs: typeof unloadJobs;
  getJobNames: typeof getJobNames;
  getJobInfo: typeof getJobInfo;
  buildJobSharedLibrary: typeof buildJobSharedLibrary;
  SharedInt: typeof SharedInt;
  SharedArrayBuffer: typeof SharedArrayBuffer;
  SharedString: typeof SharedString;
  SharedMutex: typeof SharedMutex;
  RWLock: typeof RWLock;
  Semaphore: typeof Semaphore;
  RecursiveMutex: typeof RecursiveMutex;
  SpinLock: typeof SpinLock;
  jobs: typeof jobs;
  sync: typeof sync;
  shared: typeof shared;
  threads: typeof threads;
};

export default nativeThreads;
