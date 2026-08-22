# native-threads

High-performance Node.js native multithreading addon with on-demand TypeScript JIT compilation via `scriptc` and true OS threads (`std::thread` / N-API).

[![Node.js >= 24](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](https://nodejs.org/)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)

```bash
npm install native-threads
```

---

## Overview

`native-threads` bypasses the overhead of V8 isolates and message-passing serialization by providing:
- **True OS Threads**: Spawns background worker threads using native C++ (`std::thread`) and libuv.
- **On-Demand TS JIT Compilation**: Compiles `.ts` job files directly to native C shared libraries (`.so` / `.dll` / `.dylib`) via `scriptc`, loaded dynamically at runtime via `dlopen` / `LoadLibrary`.
- **Zero-Copy Shared Memory**: Lock-free & synchronized shared data types (`SharedInt`, `SharedArrayBuffer`, `SharedString`, `SharedMutex`).
- **Rich Synchronization Primitives**: Concurrency coordination tools (`RWLock`, `Semaphore`, `RecursiveMutex`, `SpinLock`).
- **Dual Import Formats**: Full support for both ESM (`import`) and CommonJS (`require`).

---

## Documentation

Detailed documentation and references are organized in the [`docs/`](docs/) directory:

| Document | Topic & Content |
| :--- | :--- |
| **[Architecture & JIT Lifecycle](docs/architecture.md)** | Technical breakdown of `scriptc` transpilation, `clang` compilation, caching, and runtime execution. |
| **[Thread & Job Execution API](docs/api-threads.md)** | Complete reference for `spawn`, `join`, and `threadResult`. |
| **[Dynamic Job Management API](docs/api-jobs.md)** | Dynamic loading (`loadJobs`, `unloadJobs`), reflection (`getJobNames`, `getJobInfo`), and TS rules. |
| **[Shared Memory Data Structures](docs/shared-memory.md)** | `SharedInt`, `SharedArrayBuffer`, `SharedString`, and `SharedMutex`. |
| **[Synchronization Primitives](docs/synchronization.md)** | `RWLock`, `Semaphore`, `RecursiveMutex`, `SpinLock`, and selection guide. |
| **[Performance Benchmarks](docs/benchmarks.md)** | CPU-bound benchmark metrics and speedup comparisons against single-threaded JS. |

---

## Quick Reference / Export Matrix

| Export | Type | Namespace Alias | Description | Reference |
| :--- | :--- | :--- | :--- | :--- |
| [`spawn`](docs/api-threads.md#spawnjobname-args) | Function | `threads.spawn`, `jobs.spawn` | Spawns an OS thread to run a registered TS job with numeric & shared primitive inputs. | [Docs](docs/api-threads.md#spawnjobname-args) |
| [`join`](docs/api-threads.md#joinhandles) | Function | `threads.join` | Asynchronously awaits completion of an array of `ThreadHandle`s without blocking the event loop. | [Docs](docs/api-threads.md#joinhandles) |
| [`threadResult`](docs/api-threads.md#threadresulthandle) | Function | `threads.result` | Retrieves the numeric return value of a completed thread, or throws if an error occurred. | [Docs](docs/api-threads.md#threadresulthandle) |
| [`loadJobs`](docs/api-jobs.md#loadjobsjobpathormanifest-options) | Function | `jobs.load` | Compiles (if changed) and loads a `.ts` file, `.json` manifest, or binary library into runtime. | [Docs](docs/api-jobs.md#loadjobsjobpathormanifest-options) |
| [`unloadJobs`](docs/api-jobs.md#unloadjobs) | Function | `jobs.unload` | Unloads the active job shared library from memory. | [Docs](docs/api-jobs.md#unloadjobs) |
| [`getJobNames`](docs/api-jobs.md#getjobnames) | Function | `jobs.names` | Returns an array of all registered job function names. | [Docs](docs/api-jobs.md#getjobnames) |
| [`getJobInfo`](docs/api-jobs.md#getjobinfo) | Function | `jobs.info` | Returns a dictionary mapping registered job names to their metadata (e.g., `arity`). | [Docs](docs/api-jobs.md#getjobinfo) |
| [`buildJobSharedLibrary`](docs/api-jobs.md#buildjobsharedlibraryoptions) | Function | `jobs.build` | Compiles a TypeScript source file into a cached shared library binary without loading it. | [Docs](docs/api-jobs.md#buildjobsharedlibraryoptions) |
| [`SharedInt`](docs/shared-memory.md#sharedint) | Class | `shared.Int`, `shared.SharedInt` | Thread-safe 64-bit atomic integer supporting lock-free atomic `get`, `set`, and `add`. | [Docs](docs/shared-memory.md#sharedint) |
| [`SharedArrayBuffer`](docs/shared-memory.md#sharedarraybuffer) | Class | `shared.Buffer`, `shared.SharedArrayBuffer` | Thread-safe contiguous byte buffer with internal reader-writer locking. | [Docs](docs/shared-memory.md#sharedarraybuffer) |
| [`SharedString`](docs/shared-memory.md#sharedstring) | Class | `shared.String`, `shared.SharedString` | Thread-safe UTF-8 string container protected by internal shared mutex. | [Docs](docs/shared-memory.md#sharedstring) |
| [`SharedMutex`](docs/shared-memory.md#sharedmutex) | Class | `sync.Mutex`, `shared.Mutex` | Mutual exclusion lock for coordinating thread access (`lock`, `tryLock`, `unlock`). | [Docs](docs/shared-memory.md#sharedmutex) |
| [`RWLock`](docs/synchronization.md#rwlock) | Class | `sync.RWLock` | Reader-Writer lock supporting multiple concurrent readers or a single exclusive writer. | [Docs](docs/synchronization.md#rwlock) |
| [`Semaphore`](docs/synchronization.md#semaphore) | Class | `sync.Semaphore` | Counting semaphore for resource-pool bounding and token acquisition. | [Docs](docs/synchronization.md#semaphore) |
| [`RecursiveMutex`](docs/synchronization.md#recursivemutex) | Class | `sync.RecursiveMutex` | Re-entrant mutex allowing the same thread to acquire nested locks without deadlocking. | [Docs](docs/synchronization.md#recursivemutex) |
| [`SpinLock`](docs/synchronization.md#spinlock) | Class | `sync.SpinLock` | Low-latency atomic busy-wait lock for ultra-short (<1μs) critical sections. | [Docs](docs/synchronization.md#spinlock) |
| [`jobs`](#grouped-namespaces) | Namespace | — | Grouped namespace for job management (`load`, `unload`, `spawn`, `names`, `info`, `build`). | [Docs](docs/api-jobs.md) |
| [`sync`](#grouped-namespaces) | Namespace | — | Grouped namespace for synchronization primitives (`Mutex`, `RWLock`, `Semaphore`, etc.). | [Docs](docs/synchronization.md) |
| [`shared`](#grouped-namespaces) | Namespace | — | Grouped namespace for shared data structures (`Int`, `Buffer`, `String`, `Mutex`). | [Docs](docs/shared-memory.md) |
| [`threads`](#grouped-namespaces) | Namespace | — | Grouped namespace for thread execution (`spawn`, `join`, `result`). | [Docs](docs/api-threads.md) |

---

## Quick Start

### 1. Define Worker Jobs (`jobs.ts`)

Export pure TypeScript functions accepting and returning `number` (compiled to native `f64`):

```typescript
// jobs.ts
export function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

export function countPrimes(start: number, end: number): number {
  let count = 0;
  for (let i = start; i <= end; i++) {
    if (i < 2) continue;
    let isP = true;
    for (let d = 2; d * d <= i; d++) {
      if (i % d === 0) { isP = false; break; }
    }
    if (isP) count++;
  }
  return count;
}
```

### 2. Load & Execute in Node.js (ESM / CJS)

```javascript
import { jobs, spawn, join, threadResult, SharedInt } from "native-threads";
import path from "node:path";

// 1. Auto-compiles & caches on first run; reloads automatically on code changes
jobs.load(path.join(process.cwd(), "jobs.ts"));

async function main() {
  // 2. Spawn native OS threads running compiled C code
  const h1 = spawn("countPrimes", 1, 500000);
  const h2 = spawn("countPrimes", 500001, 1000000);

  // 3. Or pass shared atomic primitives and arrays
  const counter = new SharedInt(20);
  const h3 = spawn("fib", counter);

  // 4. Asynchronously await completion without blocking the event loop
  await join([h1, h2, h3]);

  // 5. Retrieve numeric return results
  console.log("Total primes [1..1M]:", threadResult(h1) + threadResult(h2));
  console.log("fib(20):", threadResult(h3));
}

main();
```

---

## Grouped Namespaces

For organized, domain-specific imports, `native-threads` provides four top-level namespaces:

```javascript
import { jobs, sync, shared, threads } from "native-threads";

// jobs: load, unload, spawn, names, info, build
jobs.load("./jobs.ts");
const jobList = jobs.names();

// sync: Mutex, SharedMutex, RWLock, Semaphore, RecursiveMutex, SpinLock
const rw = new sync.RWLock();
const sem = new sync.Semaphore(4);

// shared: Int, SharedInt, Buffer, SharedArrayBuffer, String, SharedString, Mutex, SharedMutex
const counter = new shared.Int(0);
const buf = new shared.Buffer(1024);

// threads: spawn, join, result, threadResult
const h = threads.spawn("fib", 30);
await threads.join([h]);
const res = threads.result(h);
```

---

## Examples & Benchmarks

Standalone consumer examples are available in [`example/`](example/):
- **[`example/simple/`](example/simple/)**: Minimal starter with TypeScript workers, atomic integers, and mutual exclusion.
- **[`example/complex/`](example/complex/)**: Multi-worker compute pool (primes, Mandelbrot, Monte Carlo Pi, N-Body physics, matrix multiplication), shared buffers, and synchronization locks.

Run benchmarks:
```bash
npm test
```

---

## Setup & Build

### Requirements
- Node.js >= 24
- CMake >= 3.15
- C++17 compliant compiler (Clang, GCC, or MSVC)

```bash
# Clone and install dependencies
git clone https://github.com/div02-afk/threaded.git
cd threaded
npm install

# Build native addon
npm run build

# Run test suite
npm test

# Run examples
npm run example:simple
npm run example:complex
```

---

## License

ISC © [native-threads contributors](LICENSE)