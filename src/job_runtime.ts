// What `import ... from "native-threads"` means inside a job: the counterpart
// of the classes in index.d.ts, compiled into the job library. Each instance
// refers to one of the job's arguments and forwards to src/job_bridge.cpp.

declare function native_threads_operation(handle: number, operation: number, a: number, b: number): number;
declare function native_threads_read(handle: number, offset: number, into: Uint8Array): number;
declare function native_threads_write(handle: number, offset: number, data: Uint8Array): number;
declare function native_threads_set_text(handle: number, text: string): number;

// Operation numbers must match the Operation enum in src/job_bridge.cpp.

function call(handle: number, operation: number): number {
  return native_threads_operation(handle, operation, 0, 0);
}

function checkInteger(value: number): number {
  if (!(value >= -9223372036854775808 && value < 9223372036854775808)) {
    throw new RangeError("SharedInt: value is not a 64-bit integer");
  }
  return value;
}

export class SharedInt {
  private constructor(private readonly handle: number) {}
  static fromHandle(handle: number): SharedInt { return new SharedInt(handle); }

  get(): number { return call(this.handle, 0); }
  set(value: number): void { native_threads_operation(this.handle, 1, checkInteger(value), 0); }
  add(delta: number): number { return native_threads_operation(this.handle, 2, checkInteger(delta), 0); }
}

export class SharedArrayBuffer {
  private constructor(private readonly handle: number, readonly byteLength: number) {}
  static fromHandle(handle: number): SharedArrayBuffer { return new SharedArrayBuffer(handle, call(handle, 3)); }

  private check(offset: number, size: number): number {
    if (!(offset >= 0 && offset + size <= this.byteLength && offset % size === 0)) {
      throw new RangeError("SharedArrayBuffer: offset " + offset + " is out of bounds or not a multiple of " + size);
    }
    return offset;
  }

  getUint8(offset: number): number { return native_threads_operation(this.handle, 4, this.check(offset, 1), 0); }
  setUint8(offset: number, value: number): void { native_threads_operation(this.handle, 5, this.check(offset, 1), value & 255); }
  getInt32(offset: number): number { return native_threads_operation(this.handle, 6, this.check(offset, 4), 0); }
  setInt32(offset: number, value: number): void { native_threads_operation(this.handle, 7, this.check(offset, 4), value | 0); }
  getFloat64(offset: number): number { return native_threads_operation(this.handle, 8, this.check(offset, 8), 0); }
  setFloat64(offset: number, value: number): void { native_threads_operation(this.handle, 9, this.check(offset, 8), value); }

  read(offset: number, length: number): Uint8Array {
    if (!(offset >= 0 && length >= 0)) throw new RangeError("SharedArrayBuffer.read: offset and length must be >= 0");
    const start = Math.min(Math.trunc(offset), this.byteLength);
    const bytes = new Uint8Array(Math.min(Math.trunc(length), this.byteLength - start));
    native_threads_read(this.handle, start, bytes);
    return bytes;
  }

  write(offset: number, data: Uint8Array): void {
    if (native_threads_write(this.handle, offset, data) !== 1) {
      throw new RangeError("SharedArrayBuffer.write out of bounds");
    }
  }
}

export class SharedString {
  private constructor(private readonly handle: number) {}
  static fromHandle(handle: number): SharedString { return new SharedString(handle); }

  get(): string {
    const bytes = new Uint8Array(call(this.handle, 10));
    native_threads_read(this.handle, 0, bytes);
    return new TextDecoder().decode(bytes);
  }
  set(value: string): void { native_threads_set_text(this.handle, value); }
}

function acquired(ok: number): void {
  if (ok !== 1) throw new Error("this thread already holds the lock; waiting for it would deadlock");
}

function released(ok: number): void {
  if (ok !== 1) throw new Error("the lock is not held by this thread");
}

export class SharedMutex {
  private constructor(private readonly handle: number) {}
  static fromHandle(handle: number): SharedMutex { return new SharedMutex(handle); }

  lock(): void { acquired(call(this.handle, 11)); }
  tryLock(): boolean { return call(this.handle, 12) === 1; }
  unlock(): void { released(call(this.handle, 13)); }
}

export class RecursiveMutex {
  private constructor(private readonly handle: number) {}
  static fromHandle(handle: number): RecursiveMutex { return new RecursiveMutex(handle); }

  lock(): void { acquired(call(this.handle, 11)); }
  tryLock(): boolean { return call(this.handle, 12) === 1; }
  unlock(): void { released(call(this.handle, 13)); }
}

export class SpinLock {
  private constructor(private readonly handle: number) {}
  static fromHandle(handle: number): SpinLock { return new SpinLock(handle); }

  lock(): void { acquired(call(this.handle, 11)); }
  tryLock(): boolean { return call(this.handle, 12) === 1; }
  unlock(): void { released(call(this.handle, 13)); }
}

export class RWLock {
  private constructor(private readonly handle: number) {}
  static fromHandle(handle: number): RWLock { return new RWLock(handle); }

  readLock(): void { acquired(call(this.handle, 14)); }
  tryReadLock(): boolean { return call(this.handle, 15) === 1; }
  readUnlock(): void { released(call(this.handle, 16)); }
  writeLock(): void { acquired(call(this.handle, 17)); }
  tryWriteLock(): boolean { return call(this.handle, 18) === 1; }
  writeUnlock(): void { released(call(this.handle, 19)); }
}

export class Semaphore {
  private constructor(private readonly handle: number) {}
  static fromHandle(handle: number): Semaphore { return new Semaphore(handle); }

  get count(): number { return call(this.handle, 23); }
  acquire(): void { call(this.handle, 20); }
  tryAcquire(): boolean { return call(this.handle, 21) === 1; }
  release(permits: number = 1): void {
    if (!(permits >= 1 && permits < 9223372036854775808)) {
      throw new RangeError("Semaphore.release: permits must be >= 1");
    }
    native_threads_operation(this.handle, 22, permits, 0);
  }
}
