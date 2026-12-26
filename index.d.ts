/// <reference types="node" />

/**
 * Opaque handle referencing a spawned native OS thread.
 */
export type ThreadHandle = {
  readonly [threadHandleBrand]: true;
};
declare const threadHandleBrand: unique symbol;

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
 * Values accepted as job arguments. Each must match the type the job declares
 * for that parameter; a `number` parameter also accepts a `SharedInt`, which is
 * passed as its value at spawn time.
 */
export type SpawnInput = number | SharedPrimitive;

/**
 * Metadata descriptor for a registered job function.
 */
export interface JobMetadata {
  /** Number of arguments the job takes. */
  arity: number;
}

/**
 * Configuration options for loading and compiling job sources.
 */
export interface LoadJobsOptions {
  /**
   * Directory where compiled artifacts (.dll/.so/.dylib, manifest, cache) will be stored.
   * @default '.native-threads' next to the job source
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
  /** Symbol that initializes a job thread's runtime. */
  init_symbol?: string;
  /** Symbol that registers the handler for uncaught errors in jobs. */
  panic_sink_symbol?: string;
  /** Symbol that connects jobs to shared objects. Present if any source uses them. */
  callback_register_symbol?: string;
  /** Symbol that lets jobs create views of shared buffers. Present likewise. */
  map_view_symbol?: string;
  /** Version of `scriptc` that compiled the library. */
  scriptc?: string;
  /** Source content hash associated with the compilation artifact. */
  hash?: string;
  /** Exported job function signatures and metadata. */
  exports: Array<{
    name: string;
    symbol: string;
    arity: number;
    /** `"f64"` for numbers, otherwise the name of a shared type. */
    params?: string[];
    returns?: string;
  }>;
}

// ============================================================================
// Shared Data Types
//
// Job files import these types too: `import type { SharedInt } from "native-threads"`.
// Jobs receive instances as arguments; they cannot create them.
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
   * Atomically sets the 64-bit integer value. Fractions are truncated.
   * @param value New numeric value.
   * @throws {RangeError} If `value` is not finite or does not fit in 64 bits.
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

  /**
   * Views of the buffer's own memory, without copying: the fastest access there is.
   * Writes by other threads show up in them, but nothing is synchronized. Use a lock,
   * or give threads separate parts of the buffer. Bytes after the last whole
   * element are left out.
   */
  bytes(): Uint8Array;
  int32(): Int32Array;
  uint32(): Uint32Array;
  float32(): Float32Array;
  float64(): Float64Array;

  /**
   * Element access, atomic and without locking. `getInt32` and `getFloat64` use the
   * platform's byte order, and `offset` must be a multiple of the element size.
   * @throws {RangeError} If `offset` is out of bounds or misaligned.
   */
  getUint8(offset: number): number;
  setUint8(offset: number, value: number): void;
  getInt32(offset: number): number;
  setInt32(offset: number, value: number): void;
  getFloat64(offset: number): number;
  setFloat64(offset: number, value: number): void;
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

/*
 * Locks belong to the thread that takes them. Waiting for one the thread already
 * holds throws, as does releasing one it does not hold. Whatever a job still holds
 * when it ends, or throws, is released.
 */

/**
 * Standard mutual exclusion lock for synchronizing critical sections across threads.
 */
export class SharedMutex {
  constructor();

  /**
   * Blocks the calling thread until the mutex is locked.
   * @throws {Error} If this thread already holds it.
   */
  lock(): void;

  /**
   * Attempts to lock the mutex without blocking.
   * @returns `true` if lock acquired successfully, `false` otherwise.
   */
  tryLock(): boolean;

  /**
   * Releases ownership of the mutex.
   * @throws {Error} If this thread does not hold it.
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
  /** Releases shared read-lock. Throws if no read lock is held. */
  readUnlock(): void;
  /** Blocks until exclusive write-lock is acquired. */
  writeLock(): void;
  /** Attempts to acquire exclusive write-lock without blocking. */
  tryWriteLock(): boolean;
  /** Releases exclusive write-lock. Throws if it is not held. */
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
  /** Releases one level of the recursive lock. Throws if this thread does not hold it. */
  unlock(): void;
}

/**
 * Low-latency atomic spin-lock using busy-wait CPU polling (`std::atomic_flag`).
 * Ideal for ultra-short (<1μs) critical sections where context switching overhead is undesirable.
 */
export class SpinLock {
  constructor();

  /** Busy-waits until the lock is acquired, yielding to other threads if that takes long. */
  lock(): void;
  /** Single-attempt non-blocking atomic test-and-set. */
  tryLock(): boolean;
  /** Releases the spin-lock. Throws if this thread does not hold it. */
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
 * Waits for every handle to finish without blocking the event loop. Handles may be joined more than once.
 *
 * @param handles Array of thread handles to wait for. Nullable entries are safely ignored.
 * @returns A Promise resolving when all threads finish execution.
 * Rejects, once all of them are done, with the error of the first job in the array that threw.
 */
export function join(handles: (ThreadHandle | null | undefined)[]): Promise<void>;

/**
 * Retrieves the numeric return value of a completed thread handle.
 *
 * @param handle The thread handle to inspect.
 * @returns The return value of the job, or `undefined` if it is still running or returns `void`.
 * @throws {Error} If the job threw.
 */
export function threadResult(handle: ThreadHandle): number | undefined;

/**
 * Compiles and loads TypeScript job functions dynamically into the native runtime.
 *
 * - If a `.ts` file or directory path is passed, automatically checks source changes,
 *   compiles into a shared library (.dll / .so / .dylib) inside `outputDir` (.native-threads), and loads it.
 * - If a `.json` manifest path is passed, loads the referenced shared library.
 * - If a `.so` / `.dll` / `.dylib` path is passed, loads the library with its companion manifest.
 * - If omitted, uses `jobs.ts`, `workers.ts` or `src/jobs.ts` from the working directory.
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
 * Clears the job registry. The library is unmapped once jobs still running from it finish.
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
export function buildJobSharedLibrary(
  options?: Omit<LoadJobsOptions, "libraryPath"> & { inputPath?: string }
): {
  libraryPath: string;
  manifest: JobManifest;
  cached: boolean;
};

// ============================================================================
// Grouped Namespaces
// ============================================================================

/** Job compilation and management. */
export const jobs: {
  readonly load: typeof loadJobs;
  readonly unload: typeof unloadJobs;
  readonly spawn: typeof spawn;
  readonly names: typeof getJobNames;
  readonly info: typeof getJobInfo;
  readonly build: typeof buildJobSharedLibrary;
};

/** Thread execution. */
export const threads: {
  readonly spawn: typeof spawn;
  readonly join: typeof join;
  readonly result: typeof threadResult;
  readonly threadResult: typeof threadResult;
};

/** Shared data structures. */
export const shared: {
  readonly SharedInt: typeof SharedInt;
  readonly Int: typeof SharedInt;
  readonly SharedArrayBuffer: typeof SharedArrayBuffer;
  readonly Buffer: typeof SharedArrayBuffer;
  readonly SharedString: typeof SharedString;
  readonly String: typeof SharedString;
  readonly SharedMutex: typeof SharedMutex;
  readonly Mutex: typeof SharedMutex;
};

/** Synchronization primitives. */
export const sync: {
  readonly SharedMutex: typeof SharedMutex;
  readonly Mutex: typeof SharedMutex;
  readonly RWLock: typeof RWLock;
  readonly Semaphore: typeof Semaphore;
  readonly RecursiveMutex: typeof RecursiveMutex;
  readonly SpinLock: typeof SpinLock;
};

declare const nativeThreads: {
  readonly spawn: typeof spawn;
  readonly join: typeof join;
  readonly threadResult: typeof threadResult;
  readonly loadJobs: typeof loadJobs;
  readonly unloadJobs: typeof unloadJobs;
  readonly getJobNames: typeof getJobNames;
  readonly getJobInfo: typeof getJobInfo;
  readonly buildJobSharedLibrary: typeof buildJobSharedLibrary;
  readonly SharedInt: typeof SharedInt;
  readonly SharedArrayBuffer: typeof SharedArrayBuffer;
  readonly SharedString: typeof SharedString;
  readonly SharedMutex: typeof SharedMutex;
  readonly RWLock: typeof RWLock;
  readonly Semaphore: typeof Semaphore;
  readonly RecursiveMutex: typeof RecursiveMutex;
  readonly SpinLock: typeof SpinLock;
  readonly jobs: typeof jobs;
  readonly threads: typeof threads;
  readonly shared: typeof shared;
  readonly sync: typeof sync;
};

export default nativeThreads;
