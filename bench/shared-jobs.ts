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
  const size = buffer.byteLength;
  let total = 0;
  for (let i = 0; i < times; ) {
    for (let at = 0; at < size; at += 8, i++) total += buffer.getFloat64(at);
  }
  return total;
}

export function readView(buffer: SharedArrayBuffer, times: number): number {
  const view = buffer.int32();
  let total = 0;
  for (let done = 0; done < times; done += view.length) {
    for (let i = 0; i < view.length; i++) total += view[i];
  }
  return total;
}

export function writeView(buffer: SharedArrayBuffer, times: number): void {
  const view = buffer.int32();
  for (let done = 0; done < times; done += view.length) {
    for (let i = 0; i < view.length; i++) view[i] = i + done;
  }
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
