# Synchronization primitives

> [!WARNING]
> `lock()`, `readLock()`, `writeLock()` and `acquire()` block the calling thread. On the main thread that stops the event loop, and waiting for something only the event loop can release never returns. Prefer the `try` variants there. Compiled jobs [cannot use these locks](shared-memory.md#passing-shared-objects-to-jobs).

| Primitive | Use |
| :--- | :--- |
| [`SharedMutex`](#sharedmutex) | General mutual exclusion |
| [`RWLock`](#rwlock) | Data that is read far more often than written |
| [`Semaphore`](#semaphore) | Limiting access to a pool of resources |
| [`RecursiveMutex`](#recursivemutex) | Nested locking by the same thread |
| [`SpinLock`](#spinlock) | Critical sections well under a microsecond |

Releasing a mutex or `RWLock` that is not held throws an `Error`.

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

Has the same methods as `SharedMutex`, but waits by spinning on the CPU. It does not track whether it is held.
