import type { Buffer } from "node:buffer";

/**
 * Threaded: High-performance Node.js Native Multithreading Addon with Scriptc Worker Integration
 */

export type ThreadHandle = {
  readonly __brand: unique symbol;
};

export type SharedData = SharedInt | SharedArrayBuffer | SharedString;

export interface WorkerMetadata {
  arity: number;
}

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

/**
 * Spawns a native OS thread optionally attached to shared memory and a mutex.
 */
export function spawn(data?: SharedData, mutex?: SharedMutex): ThreadHandle;

/**
 * Spawns a native OS thread running a compiled TypeScript worker function.
 */
export function spawnTs(workerName: string, ...args: number[]): ThreadHandle;

/**
 * Asynchronously waits for the specified thread handles to finish execution.
 */
export function join(handles: (ThreadHandle | null | undefined)[]): Promise<void>;

/**
 * Retrieves the numeric return value of a completed spawnTs thread handle.
 */
export function threadResult(handle: ThreadHandle): number | undefined;

/**
 * Returns a list of all registered worker function names.
 */
export function getWorkerNames(): string[];

/**
 * Returns metadata dictionary (such as arity) for all registered worker functions.
 */
export function getWorkerInfo(): Record<string, WorkerMetadata>;
