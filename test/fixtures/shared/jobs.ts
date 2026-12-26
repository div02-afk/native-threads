import type {
  SharedInt, SharedArrayBuffer, SharedString, SharedMutex, RWLock, Semaphore, RecursiveMutex, SpinLock as Spin,
} from "native-threads";

export function increment(counter: SharedInt, times: number): number {
  for (let i = 0; i < times; i++) counter.add(1);
  return counter.get();
}

/** Loses updates unless `mutex` excludes the other threads. */
export function incrementLocked(mutex: SharedMutex, counter: SharedInt, times: number): void {
  for (let i = 0; i < times; i++) {
    mutex.lock();
    counter.set(counter.get() + 1);
    mutex.unlock();
  }
}

export function incrementSpin(lock: Spin, buffer: SharedArrayBuffer, times: number): void {
  for (let i = 0; i < times; i++) {
    lock.lock();
    buffer.setFloat64(8, buffer.getFloat64(8) + 1);
    lock.unlock();
  }
}

export function incrementRecursive(lock: RecursiveMutex, counter: SharedInt, times: number): void {
  for (let i = 0; i < times; i++) {
    lock.lock();
    lock.lock();
    counter.set(counter.get() + 1);
    lock.unlock();
    lock.unlock();
  }
}

/** Writers keep both numbers equal; returns how often a reader saw them differ. */
export function readWrite(lock: RWLock, buffer: SharedArrayBuffer, times: number, writer: number): number {
  let torn = 0;
  for (let i = 0; i < times; i++) {
    if (writer === 1) {
      lock.writeLock();
      const next = buffer.getInt32(0) + 1;
      buffer.setInt32(0, next);
      buffer.setInt32(4, next);
      lock.writeUnlock();
    } else {
      lock.readLock();
      if (buffer.getInt32(0) !== buffer.getInt32(4)) torn++;
      lock.readUnlock();
    }
  }
  return torn;
}

/** Returns the largest number of threads seen inside the semaphore. */
export function limited(slots: Semaphore, inside: SharedInt, times: number): number {
  let most = 0;
  for (let i = 0; i < times; i++) {
    slots.acquire();
    most = Math.max(most, inside.add(1));
    inside.add(-1);
    slots.release();
  }
  return most;
}

export function squareBytes(buffer: SharedArrayBuffer, offset: number, length: number): number {
  const bytes = buffer.read(offset, length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = bytes[i] * bytes[i];
  buffer.write(offset, bytes.subarray(0, bytes.length));
  return bytes.length;
}

export function setElements(buffer: SharedArrayBuffer): number {
  buffer.setUint8(0, 257);
  buffer.setInt32(4, -5);
  buffer.setFloat64(8, 0.5);
  return buffer.getUint8(0) + buffer.getInt32(4) + buffer.getFloat64(8) + buffer.byteLength;
}

export function getElement(buffer: SharedArrayBuffer, offset: number): number {
  return buffer.getInt32(offset);
}

export function overflowWrite(buffer: SharedArrayBuffer): void {
  buffer.write(buffer.byteLength - 1, new Uint8Array(2));
}

export function appendText(text: SharedString, times: number): number {
  for (let i = 0; i < times; i++) text.set(text.get() + "é🚀" + i);
  return text.get().length;
}

export function throwLocked(mutex: SharedMutex, lock: RWLock): void {
  mutex.lock();
  lock.writeLock();
  throw new Error("while locked");
}

export function returnLocked(mutex: SharedMutex, lock: RWLock): void {
  mutex.lock();
  lock.readLock();
}

export function lockTwice(first: SharedMutex, second: SharedMutex): void {
  first.lock();
  second.lock();
}

export function unlockForeign(mutex: SharedMutex): void {
  mutex.unlock();
}

export function tryLock(mutex: SharedMutex, lock: RWLock, slots: Semaphore): number {
  return (mutex.tryLock() ? 1 : 0) + (lock.tryReadLock() ? 2 : 0) + (lock.tryWriteLock() ? 4 : 0) +
    (slots.tryAcquire() ? 8 : 0) + 16 * slots.count;
}

/** Waits for the main thread to open the gate. */
export function waitForGate(gate: Semaphore, value: SharedInt): number {
  gate.acquire();
  return value.get();
}

export function plain(value: number): number {
  return value;
}

/** Adds one to every element of a stripe, directly in shared memory. */
export function bumpStripe(buffer: SharedArrayBuffer, first: number, step: number, times: number): void {
  const view = buffer.int32();
  for (let k = 0; k < times; k++) {
    for (let i = first; i < view.length; i += step) view[i] = view[i] + 1;
  }
}

export function incrementViewLocked(mutex: SharedMutex, buffer: SharedArrayBuffer, times: number): void {
  const view = buffer.int32();
  for (let i = 0; i < times; i++) {
    mutex.lock();
    view[0] = view[0] + 1;
    mutex.unlock();
  }
}

/** Creates many views of two buffers next to ordinary arrays, which must stay separate. */
export function mixViews(a: SharedArrayBuffer, b: SharedArrayBuffer, times: number): number {
  let total = 0;
  for (let i = 0; i < times; i++) {
    const own = new Uint8Array(a.byteLength);
    const first = a.bytes();
    const second = b.bytes();
    const same = a.bytes().subarray(1);
    own[0] = 100;
    first[0] = 1;
    second[0] = 2;
    same[0] = 3;
    const copy = first.slice(0, 2);
    copy[0] = 50;
    total = first[0] + second[0] + first[1] + own[0] + own[1];
  }
  return total;
}

export function viewKinds(buffer: SharedArrayBuffer): number {
  buffer.float64()[2] = 0.25;
  buffer.uint32()[0] = 4294967295;
  buffer.float32()[1] = 0.5;
  buffer.bytes()[8] = 7;
  return buffer.int32()[0] + buffer.float32()[1] + 1000 * buffer.int32().length + buffer.getUint8(8) + buffer.float64()[2];
}

/** Writes outside the view, and returns 1 if reading there gives undefined. */
export function reachOutsideView(buffer: SharedArrayBuffer, index: number): number {
  const view = buffer.int32();
  view[index] = 7;
  return view[index] === undefined ? 1 : 0;
}

export function usesRegex(buffer: SharedArrayBuffer): number {
  return /^a+$/.test("aaa") ? buffer.bytes().length : 0;
}
