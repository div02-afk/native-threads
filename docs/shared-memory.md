# Shared data types

These objects keep their data in native memory, and every operation on them is thread-safe.

## Passing shared objects to jobs

Declare parameters with the types from this package, and pass the objects to `spawn()`. The job and the main thread then work on the same memory:

```typescript
// jobs.ts
import type { SharedInt, SharedArrayBuffer } from "native-threads";

/** Doubles every byte. Threads claim 4 KiB blocks until none are left. */
export function doubleAll(next: SharedInt, data: SharedArrayBuffer): void {
  const size = 4096;
  for (let at = next.add(size) - size; at < data.byteLength; at = next.add(size) - size) {
    const block = data.read(at, size);
    for (let i = 0; i < block.length; i++) block[i] = block[i] * 2;
    data.write(at, block);
  }
}
```

```javascript
const next = new shared.Int();
const data = new shared.Buffer(1 << 20);
await join([1, 2, 3, 4].map(() => spawn("doubleAll", next, data)));
```

- All data types below and all [locks](synchronization.md) work this way, with the same methods as on the main thread. Helper files can import the types too.
- `spawn()` throws a `TypeError` if an argument does not have the declared type. A parameter declared as `number` also accepts a `SharedInt`, and receives its value at the time of the call.
- Shared objects stay alive until every job using them has finished.
- Jobs cannot create, return or store shared objects in one another.
- In jobs, `SharedArrayBuffer.read()` returns a plain `Uint8Array`, without the extra methods of Node's `Buffer`.
- Only named imports are supported (`import type { ... }`), and nothing but these types can be used in a job.

Individual operations are thread-safe, but sequences of them are not: `counter.set(counter.get() + 1)` can lose updates. Use `add()`, or hold a lock.

Each operation is a call out of compiled code, which takes [tens of nanoseconds or more](benchmarks.md#shared-objects). In tight loops, use [views](#views), and add up totals locally before a single `add()`.

## `SharedInt`

Atomic 64-bit integer.

```typescript
class SharedInt {
  constructor(initialValue?: number); // default: 0
  get(): number;
  set(value: number): void;
  add(delta: number): number; // returns the new value
}
```

Fractions are truncated. Values that are not finite or do not fit in 64 bits throw a `RangeError`. As with any JavaScript number, results beyond `Number.MAX_SAFE_INTEGER` lose precision.

## `SharedArrayBuffer`

Fixed-size byte buffer protected by a reader-writer lock. This is not the JavaScript built-in of the same name; import it as `shared.Buffer` to avoid shadowing.

```typescript
class SharedArrayBuffer {
  constructor(byteLength: number);
  readonly byteLength: number;
  read(offset: number, length: number): Buffer; // copies; shorter near the end
  write(offset: number, data: Uint8Array): void; // RangeError if out of bounds

  bytes(): Uint8Array; // views of the same memory, not copies
  int32(): Int32Array;
  uint32(): Uint32Array;
  float32(): Float32Array;

  getUint8(offset: number): number;
  setUint8(offset: number, value: number): void;
  getInt32(offset: number): number;
  setInt32(offset: number, value: number): void;
  getFloat64(offset: number): number;
  setFloat64(offset: number, value: number): void;
}
```

Element access is atomic and does not take the lock. Offsets are in bytes, and must be in bounds and a multiple of the element size, otherwise a `RangeError` is thrown. Values use the platform's byte order and wrap like typed array elements.

`read()` and `write()` are atomic with respect to each other, but may observe a concurrent element write halfway through the block. Use a lock where that matters.

### Views

`bytes()`, `int32()`, `uint32()` and `float32()` return typed arrays that use the buffer's own memory. In jobs, that makes reading or writing an element a plain memory access instead of a call, [tens of times faster](benchmarks.md#shared-objects) than the methods above:

```typescript
import type { SharedArrayBuffer } from "native-threads";

/** Each of `threads` jobs scales its own part of the buffer. */
export function scale(data: SharedArrayBuffer, index: number, threads: number, factor: number): void {
  const all = data.float32();
  const size = Math.ceil(all.length / threads);
  const part = all.subarray(index * size, (index + 1) * size);
  for (let i = 0; i < part.length; i++) part[i] = part[i] * factor;
}
```

- Nothing is synchronized. Give threads separate parts of the buffer, as above, or hold a [lock](synchronization.md) while using a view that others write to. In particular, do not wait for another thread by reading a view in a loop: the compiler may read it only once. Use a `Semaphore`, or `getInt32()`.
- In jobs, an index out of bounds throws. On the main thread it behaves like any typed array.
- Loops written exactly as `for (let i = 0; i < view.length; i++)` compile to the fastest code. Use `subarray()` to select a range.
- `scriptc` has no `Float64Array` yet, so there is no such view. Use `getFloat64()` and `setFloat64()`.
- Views of 4-byte elements leave out any bytes after the last whole element.
- On the main thread, a view keeps the memory alive by itself. In a job, it is valid until the job ends.

## `SharedString`

UTF-8 string protected by a reader-writer lock.

```typescript
class SharedString {
  constructor(initialText?: string); // default: ""
  get(): string;
  set(value: string): void;
}
```
