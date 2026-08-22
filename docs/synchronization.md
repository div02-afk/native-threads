# Concurrency & Synchronization Primitives (`sync.*`)

`native-threads` includes a high-performance suite of synchronization primitives built in native C++ to coordinate threads, manage access contention, and prevent race conditions.

---

## Primitives Decision Matrix

| Primitive | Primary Use Case | Blocking Mechanism | Re-entrant? | Overhead |
| :--- | :--- | :--- | :--- | :--- |
| **[`SharedMutex`](#sharedmutex)** | General-purpose critical section protection | OS thread sleep / wake | No | Low |
| **[`RWLock`](#rwlock)** | Read-heavy shared structures (e.g. caches) | Shared readers / Exclusive writer | No | Medium |
| **[`Semaphore`](#semaphore)** | Bounded resource pools & worker limits | OS thread sleep / wake | N/A | Low |
| **[`RecursiveMutex`](#recursivemutex)** | Nested / recursive function call locking | OS thread sleep / wake | **Yes** | Low |
| **[`SpinLock`](#spinlock)** | Ultra-short critical sections (< 1μs) | Busy-wait CPU spinning (no syscall) | No | **Lowest** |

---

## `RWLock`

Reader-Writer Lock allowing multiple simultaneous readers or one exclusive writer.

```typescript
class RWLock {
  constructor();
  readLock(): void;        // Blocks until shared read-lock is acquired
  tryReadLock(): boolean;  // Non-blocking read lock attempt
  readUnlock(): void;      // Releases read lock
  writeLock(): void;       // Blocks until exclusive write-lock is acquired
  tryWriteLock(): boolean; // Non-blocking write lock attempt
  writeUnlock(): void;     // Releases write lock
}
```

---

## `Semaphore`

Counting semaphore for resource pooling and concurrency throttling.

```typescript
class Semaphore {
  constructor(initialPermits?: number); // Defaults to 0
  readonly count: number;               // Current available permit count
  acquire(): void;                      // Blocks until permit is available, then decrements
  tryAcquire(): boolean;                // Non-blocking; returns true if acquired
  release(permits?: number): void;      // Increments count by permits (default: 1)
}
```

---

## `RecursiveMutex`

Re-entrant mutual exclusion lock allowing the same thread to acquire nested locks without self-deadlock.

```typescript
class RecursiveMutex {
  constructor();
  lock(): void;         // Acquires recursive lock (increments depth)
  tryLock(): boolean;   // Non-blocking acquisition attempt
  unlock(): void;       // Releases recursive lock (decrements depth)
}
```

---

## `SpinLock`

Low-overhead atomic spin-lock using busy-wait polling (`std::atomic_flag`). Ideal for ultra-short (<1μs) critical sections where thread context switching is too expensive.

```typescript
class SpinLock {
  constructor();
  lock(): void;         // Busy-waits until lock acquired (no OS context switch)
  tryLock(): boolean;   // Single-attempt atomic test-and-set
  unlock(): void;       // Releases atomic flag
}
```
