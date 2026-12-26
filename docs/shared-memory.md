# Shared data types

These objects keep their data in native memory, and every operation on them is thread-safe.

## Passing shared objects to jobs

Any shared object or lock can be passed to `spawn()`, and stays alive until the job finishes. Jobs only receive numbers, however:

- A `SharedInt` arrives as its value at the time of the `spawn()` call. Later changes are not visible to the job.
- Everything else arrives as an opaque address. Job code cannot dereference it, so it is only useful as an identifier.

Jobs therefore cannot read or write shared memory, or take locks. Return results from the job instead, and combine them after `join()`.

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
}
```

## `SharedString`

UTF-8 string protected by a reader-writer lock.

```typescript
class SharedString {
  constructor(initialText?: string); // default: ""
  get(): string;
  set(value: string): void;
}
```
