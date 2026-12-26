import type { SharedInt, SharedArrayBuffer, SharedString, SharedMutex, SpinLock } from "native-threads";

export function empty(times: number): number {
  let total = 0;
  for (let i = 0; i < times; i++) total += i;
  return total;
}

export function addInt(counter: SharedInt, times: number): void {
  for (let i = 0; i < times; i++) counter.add(1);
}

export function getFloat64(buffer: SharedArrayBuffer, times: number): number {
  let total = 0;
  for (let i = 0; i < times; i++) total += buffer.getFloat64((i % 512) * 8);
  return total;
}

export function read4K(buffer: SharedArrayBuffer, times: number): number {
  let total = 0;
  for (let i = 0; i < times; i++) total += buffer.read(0, 4096)[i % 4096];
  return total;
}

export function getString(text: SharedString, times: number): number {
  let total = 0;
  for (let i = 0; i < times; i++) total += text.get().length;
  return total;
}

export function lockMutex(mutex: SharedMutex, times: number): void {
  for (let i = 0; i < times; i++) {
    mutex.lock();
    mutex.unlock();
  }
}

export function lockSpin(lock: SpinLock, times: number): void {
  for (let i = 0; i < times; i++) {
    lock.lock();
    lock.unlock();
  }
}
