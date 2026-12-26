# Synchronization primitives

> [!WARNING]
> `lock()`, `readLock()`, `writeLock()` and `acquire()` block the calling thread. On the main thread that stops the event loop, and waiting for something only the event loop can release never returns. Prefer the `try` variants there.

| Primitive | Use |
| :--- | :--- |
| [`SharedMutex`](#sharedmutex) | General mutual exclusion |
| [`RWLock`](#rwlock) | Data that is read far more often than written |
| [`Semaphore`](#semaphore) | Limiting access to a pool of resources |
| [`RecursiveMutex`](#recursivemutex) | Nested locking by the same thread |
| [`SpinLock`](#spinlock) | Critical sections well under a microsecond |

All of them can be [passed to jobs](shared-memory.md#passing-shared-objects-to-jobs):

```typescript
import type { SharedMutex, SharedArrayBuffer } from "native-threads";

export function transfer(mutex: SharedMutex, accounts: SharedArrayBuffer, amount: number): void {
  mutex.lock();
  accounts.setFloat64(0, accounts.getFloat64(0) - amount);
  accounts.setFloat64(8, accounts.getFloat64(8) + amount);
  mutex.unlock();
}
```

Except for `Semaphore`, locks belong to the thread that takes them:

- Releasing a lock the thread does not hold throws an `Error`.
- So does waiting for one it already holds, which would never return. The `try` variants return `false`. `RecursiveMutex` and nested read locks are allowed.
- Locks a job still holds when it returns or throws are released, so other threads do not hang. Data the lock protects may have been left half-updated. Semaphore permits are not returned.

Deadlocks between threads, such as two jobs taking the same two locks in opposite order, are not detected.

## `SharedMutex`

```typescript
class SharedMutex {
  lock(): void;
  tryLock(): boolean;
  unlock(): void;
}
```

```javascript
const mutex = new SharedMutex();
if (mutex.tryLock()) {
  try {
    // critical section
  } finally {
    mutex.unlock();
  }
}
```

## `RWLock`

```typescript
class RWLock {
  readLock(): void;
  tryReadLock(): boolean;
  readUnlock(): void;
  writeLock(): void;
  tryWriteLock(): boolean;
  writeUnlock(): void;
}
```

## `Semaphore`

```typescript
class Semaphore {
  constructor(initialPermits?: number); // default: 0
  readonly count: number;
  acquire(): void;
  tryAcquire(): boolean;
  release(permits?: number): void; // default: 1
}
```

## `RecursiveMutex`

Has the same methods as `SharedMutex`. The owning thread can lock it repeatedly, and must unlock it the same number of times.

## `SpinLock`

Has the same methods as `SharedMutex`, but waits by spinning on the CPU. If that takes long, it lets other threads run between attempts.
