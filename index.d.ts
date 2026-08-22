/// <reference types="node" />

/**
 * native-threads: High-performance Node.js Native Multithreading Addon with JIT Job Compilation
 */

/**
 * Opaque handle referencing a spawned native OS thread.
 */
export type ThreadHandle = {
  readonly __brand: unique symbol;
};

/**
 * Union of thread-safe shared memory data types.
 */
export type SharedData = SharedInt | SharedArrayBuffer | SharedString;

/**
 * Union of thread-safe shared memory data types and synchronization primitives.
 */
export type SharedPrimitive =
  | SharedInt
  | SharedArrayBuffer
  | SharedString
  | SharedMutex
  | RWLock
  | Semaphore
  | RecursiveMutex
  | SpinLock;

/**
 * Union of valid input values that can be passed to native worker threads or jobs.
 */
export type SpawnInput = number | SharedPrimitive;

/**
 * Metadata descriptor for a registered job function.
 */
export interface JobMetadata {
  /**
   * Expected count of numeric arguments for this job function.
   */
  arity: number;
}

/**
 * Configuration options for loading and compiling job sources.
 */
export interface LoadJobsOptions {
  /**
   * Directory where compiled artifacts (.dll/.so/.dylib, manifest, cache) will be stored.
   * @default '.native-threads'
   */
  outputDir?: string;

  /**
   * Force recompilation even if source files have not changed.
   * @default false
   */
  force?: boolean;

  /**
   * Verbose logging for compiler and linker steps.
   * @default false
   */
  verbose?: boolean;

  /**
   * Custom path to shared library binary (for object manifest usage).
   */
  libraryPath?: string;
}

/**
 * Manifest definition describing a compiled job shared library.
 */
export interface JobManifest {
  /** Relative or absolute path to the compiled shared library binary. */
  library: string;
  /** Initialization symbol exported by the shared library. */
  init_symbol?: string;
  /** Source content hash associated with the compilation artifact. */
  hash?: string;
  /** Exported job function signatures and metadata. */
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

/**
 * Thread-safe 64-bit atomic integer supporting lock-free reads, writes, and additions.
 */
export class SharedInt {
  /**
   * Creates a new `SharedInt` instance.
   * @param initialValue Optional initial numeric value (default: 0).
   */
  constructor(initialValue?: number);

  /**
   * Atomically reads the current 64-bit integer value.
   * @returns Current numeric value.
   */
  get(): number;

  /**
   * Atomically sets the 64-bit integer value.
   * @param value New numeric value.
   */
  set(value: number): void;

  /**
   * Atomically adds `delta` to the current value and returns the resulting value.
   * @param delta Amount to add (can be negative for subtraction).
   * @returns The updated numeric value after addition.
   */
  add(delta: number): number;
}

/**
 * Thread-safe contiguous byte buffer with internal reader-writer locking.
 */
export class SharedArrayBuffer {
  /**
   * Allocates a new thread-safe shared byte buffer of the specified size.
   * @param size Buffer capacity in bytes.
   */
  constructor(size: number);

  /**
   * Total capacity of the shared buffer in bytes.
   */
  readonly byteLength: number;

  /**
   * Writes data from a Node.js `Buffer` or `Uint8Array` into the shared buffer at `offset`.
   * @param offset Byte offset at which to start writing.
   * @param data Buffer containing payload to copy.
   * @throws {RangeError} If offset + data length exceeds buffer capacity.
   */
  write(offset: number, data: Uint8Array | Buffer): void;

  /**
   * Reads a slice of bytes from the shared buffer into a new Node.js `Buffer`.
   * @param offset Byte offset from which to begin reading.
   * @param length Number of bytes to read.
   * @returns Node.js `Buffer` containing the copied slice.
   */
  read(offset: number, length: number): Buffer;
}

/**
 * Thread-safe UTF-8 string container protected by internal shared mutex.
 */
export class SharedString {
  /**
   * Creates a new `SharedString` instance.
   * @param initialText Initial string content.
   */
  constructor(initialText?: string);

  /**
   * Returns a snapshot copy of the current string value.
   */
  get(): string;

  /**
   * Thread-safely replaces the string value.
   * @param value New string content.
   */
  set(value: string): void;
}

// ============================================================================
// Synchronization Primitives
// ============================================================================

/**
 * Standard mutual exclusion lock for synchronizing critical sections across threads.
 */
export class SharedMutex {
  constructor();

  /**
   * Blocks the calling thread until the mutex is locked.
   */
  lock(): void;

  /**
   * Attempts to lock the mutex without blocking.
   * @returns `true` if lock acquired successfully, `false` otherwise.
   */
  tryLock(): boolean;

  /**
   * Releases ownership of the mutex.
   */
  unlock(): void;
}

/**
 * Reader-Writer Lock allowing multiple simultaneous readers or one exclusive writer.
 */
export class RWLock {
  constructor();

  /** Blocks until shared read-lock is acquired. */
  readLock(): void;
  /** Attempts to acquire shared read-lock without blocking. */
  tryReadLock(): boolean;
  /** Releases shared read-lock. */
  readUnlock(): void;
  /** Blocks until exclusive write-lock is acquired. */
  writeLock(): void;
  /** Attempts to acquire exclusive write-lock without blocking. */
  tryWriteLock(): boolean;
  /** Releases exclusive write-lock. */
  writeUnlock(): void;
}

/**
 * Counting semaphore for resource pooling and concurrency throttling.
 */
export class Semaphore {
  /**
   * Creates a new `Semaphore` initialized with `initialPermits` available tokens.
   * @param initialPermits Initial permit count (default: 0, must be >= 0).
   */
  constructor(initialPermits?: number);

  /** Current available permit count snapshot. */
  readonly count: number;

  /**
   * Blocks the calling thread until a permit is available, then decrements the count.
   */
  acquire(): void;

  /**
   * Attempts to acquire a permit without blocking.
   * @returns `true` if acquired, `false` if no permits were available.
   */
  tryAcquire(): boolean;

  /**
   * Releases one or more permits back to the semaphore and wakes waiting threads.
   * @param permits Number of permits to release (default: 1, must be >= 1).
   */
  release(permits?: number): void;
}

/**
 * Re-entrant mutual exclusion lock allowing the same thread to acquire nested locks without self-deadlocking.
 */
export class RecursiveMutex {
  constructor();

  /** Acquires the lock, incrementing the recursion depth for the owning thread. */
  lock(): void;
  /** Non-blocking attempt to acquire the recursive lock. */
  tryLock(): boolean;
  /** Releases one level of the recursive lock. */
  unlock(): void;
}

/**
 * Low-latency atomic spin-lock using busy-wait CPU polling (`std::atomic_flag`).
 * Ideal for ultra-short (<1μs) critical sections where context switching overhead is undesirable.
 */
export class SpinLock {
  constructor();

  /** Busy-waits until lock is acquired without yielding to the OS scheduler. */
  lock(): void;
  /** Single-attempt non-blocking atomic test-and-set. */
  tryLock(): boolean;
  /** Releases the spin-lock. */
  unlock(): void;
}

// ============================================================================
// Core Thread & Job APIs
// ============================================================================

/**
 * Spawns a native OS thread dedicated to running a compiled TypeScript job function.
 * Supports numeric arguments and shared primitive inputs (or an array of arguments).
 *
 * @param jobName Name of the exported TypeScript job function.
 * @param args Arguments matching the job function's exact arity (numbers or shared primitives).
 * @returns An opaque `ThreadHandle`.
 * @throws {TypeError} If `jobName` is not a string, argument count does not match arity, or arguments are invalid.
 * @throws {RangeError} If `jobName` is not registered or no job library is loaded.
 */
export function spawn(jobName: string, ...args: SpawnInput[]): ThreadHandle;
export function spawn(jobName: string, args: SpawnInput[]): ThreadHandle;



/**
 * Asynchronously awaits completion of an array of `ThreadHandle`s on libuv's thread pool without blocking the event loop.
 *
 * @param handles Array of thread handles to wait for. Nullable entries are safely ignored.
 * @returns A Promise resolving when all threads finish execution.
 * @throws {Error} If any thread encountered a native panic or error.
 */
export function join(handles: (ThreadHandle | null | undefined)[]): Promise<void>;

/**
 * Retrieves the numeric return value of a completed thread handle.
 *
 * @param handle The thread handle to inspect.
 * @returns The numeric return value of the job, or `undefined` if not ready / no return value.
 * @throws {Error} If the worker failed with an error or panic.
 */
export function threadResult(handle: ThreadHandle): number | undefined;

/**
 * Compiles and loads TypeScript job functions dynamically into the native runtime.
 *
 * - If a `.ts` file or directory path is passed, automatically checks source changes,
 *   compiles into a shared library (.dll / .so / .dylib) inside `outputDir` (.native-threads), and loads it.
 * - If a `.json` manifest path is passed, loads the referenced shared library.
 * - If a `.so` / `.dll` / `.dylib` path is passed, loads the library with its companion manifest.
 * - If omitted, automatically discovers default `jobs.ts` or `workers.ts`.
 *
 * @param jobPathOrManifest Path to source/manifest or manifest object.
 * @param options Compilation and cache configuration options.
 * @returns `true` if loaded successfully.
 */
export function loadJobs(
  jobPathOrManifest?: string | JobManifest,
  options?: LoadJobsOptions
): boolean;

/**
 * Unloads the currently active job shared library from memory and clears the registry.
 */
export function unloadJobs(): void;

/**
 * Returns an array of all registered and callable job function names.
 */
export function getJobNames(): string[];

/**
 * Returns a metadata dictionary (such as `arity`) for all registered job functions.
 */
export function getJobInfo(): Record<string, JobMetadata>;

/**
 * Compiles a TypeScript job source into a shared library without loading it into the runtime.
 *
 * @param options Compilation options and source input path.
 * @returns Object containing compiled library path, manifest, and cache hit status.
 */
export function buildJobSharedLibrary(options?: LoadJobsOptions & { inputPath?: string }): {
  libraryPath: string;
  manifest: JobManifest;
  cached: boolean;
};

// ============================================================================
// Grouped Namespaces
// ============================================================================

/**
 * Grouped namespace for dynamic job compilation and management.
 */
export namespace jobs {
  export const load: typeof loadJobs;
  export const unload: typeof unloadJobs;
  export const spawn: typeof import("native-threads").spawn;
  export const names: typeof getJobNames;
  export const info: typeof getJobInfo;
  export const build: typeof buildJobSharedLibrary;
}

/**
 * Grouped namespace for concurrency and synchronization primitives.
 */
export namespace sync {
  export const SharedMutex: typeof import("native-threads").SharedMutex | (new () => SharedMutex);
  export const Mutex: typeof SharedMutex;
  export const RWLock: new () => import("native-threads").RWLock;
  export const Semaphore: new (initialPermits?: number) => import("native-threads").Semaphore;
  export const RecursiveMutex: new () => import("native-threads").RecursiveMutex;
  export const SpinLock: new () => import("native-threads").SpinLock;
}

/**
 * Grouped namespace for thread-safe shared data structures.
 */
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

/**
 * Grouped namespace for thread execution and lifecycle management.
 */
export namespace threads {
  export const spawn: typeof import("native-threads").spawn;
  export const join: typeof import("native-threads").join;
  export const result: typeof import("native-threads").threadResult;
  export const threadResult: typeof import("native-threads").threadResult;
}

declare const nativeThreads: {
  spawn: typeof spawn;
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
