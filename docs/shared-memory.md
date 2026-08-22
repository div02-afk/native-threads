# Shared Memory Data Structures (`shared.*`)

`native-threads` provides thread-safe, zero-copy shared memory data structures accessible concurrently across the Node.js event loop and native background OS worker threads.

---

## `SharedInt`

Thread-safe 64-bit integer backed by native C++ atomics (`std::atomic<int64_t>`). Supports lock-free atomic operations.

```typescript
class SharedInt {
  constructor(initialValue?: number);
  get(): number;              // Returns current 64-bit integer value
  set(value: number): void;   // Sets value atomically
  add(delta: number): number; // Atomically adds delta and returns new value
}
```

### Example

```javascript
import { SharedInt } from "native-threads";

const counter = new SharedInt(100);
counter.add(25);
console.log(counter.get()); // 125
```

---

## `SharedArrayBuffer`

Thread-safe contiguous byte buffer backed by native C++ memory and protected by internal reader-writer locks (`std::shared_mutex`).

```typescript
class SharedArrayBuffer {
  constructor(byteLength: number);
  readonly byteLength: number;
  read(offset: number, length: number): Buffer;
  write(offset: number, data: Uint8Array | Buffer): void;
}
```

### Example

```javascript
import { SharedArrayBuffer } from "native-threads";

const buffer = new SharedArrayBuffer(1024);
const payload = Buffer.from("High-speed shared payload 🚀");

buffer.write(0, payload);
const readBack = buffer.read(0, payload.length);
console.log(readBack.toString("utf8"));
```

---

## `SharedString`

Thread-safe UTF-8 string container protected by an internal shared mutex.

```typescript
class SharedString {
  constructor(initialText?: string);
  get(): string;             // Returns snapshot of current string
  set(value: string): void;  // Updates string value thread-safely
}
```

### Example

```javascript
import { SharedString } from "native-threads";

const state = new SharedString("initial_state");
state.set("updated_state");
console.log(state.get()); // "updated_state"
```

---

## `SharedMutex`

Standard mutual exclusion lock for coordinating critical sections across concurrent operations.

```typescript
class SharedMutex {
  constructor();
  lock(): void;         // Blocks until lock is acquired
  tryLock(): boolean;   // Non-blocking; returns true if lock was acquired
  unlock(): void;       // Releases lock
}
```

### Example

```javascript
import { SharedMutex } from "native-threads";

const mutex = new SharedMutex();

if (mutex.tryLock()) {
  try {
    // Critical section
  } finally {
    mutex.unlock();
  }
}
```
