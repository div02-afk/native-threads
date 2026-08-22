# native-threads

`native-threads` is a high-performance Node.js native multithreading addon built with N-API and CMake. It provides native OS thread management, lock-free and synchronized shared memory structures, concurrency synchronization primitives, and on-demand dynamic compilation/loading of TypeScript job tasks via `scriptc` and `dlopen` / `LoadLibrary`.

## Features

- **Decoupled Prebuilt Native Runtime**: `native_threads.node` is compiled once as a standalone native addon with zero compile-time job dependencies.
- **Dynamic Job Loading (`dlopen` / `LoadLibrary`)**: Load and switch job bundles at runtime using `jobs.load()` / `loadJobs()`.
- **Zero-Config On-Demand Auto-Build & Caching**: Pass your `.ts` job source directly to `jobs.load('./jobs.ts')`. Changes are automatically detected via content hashing, compiled into shared libraries (`.so` / `.dll` / `.dylib`), and cached in `.native-threads/`.
- **Unified `spawn` API**: Single intuitive `spawn("jobName", ...args)` function to run compiled jobs across native OS threads.
- **Grouped Namespaces**: Modular namespaces (`jobs`, `sync`, `shared`, `threads`) for intuitive and structured imports.
- **Shared Data Types**: Thread-safe structures for `shared.Int`, `shared.Buffer`, `shared.String`, and `shared.Mutex`.
- **Synchronization Primitives**: Concurrency primitives including `sync.RWLock`, `sync.Semaphore`, `sync.RecursiveMutex`, and `sync.SpinLock`.
- **Full TypeScript Type Definitions**: First-class type definitions provided in `index.d.ts`.
- **Modern ESM & CJS**: Supports both `import` and `require` out-of-the-box.

## Quick Start

### 1. Write TypeScript Jobs (`jobs.ts`)

```typescript
// jobs.ts
export function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

export function countPrimes(start: number, end: number): number {
  let count = 0;
  for (let i = start; i <= end; i++) {
    if (isPrime(i)) count++;
  }
  return count;
}
```

### 2. Load & Execute Jobs in Node.js (Modern ESM)

```javascript
import { jobs, spawn, join, threadResult } from "native-threads";
import path from "node:path";

// Auto-compiles on first run / if changes are detected, cached in .native-threads/
jobs.load(path.join(process.cwd(), "jobs.ts"));

console.log("Registered jobs:", jobs.names());

async function run() {
  // Spawns native OS threads running the compiled TypeScript function
  const h1 = spawn("countPrimes", 1, 500000);
  const h2 = spawn("countPrimes", 500001, 1000000);

  await join([h1, h2]);

  const totalPrimes = threadResult(h1) + threadResult(h2);
  console.log("Total primes [1..1M]:", totalPrimes);
}

run();
```

### 3. Shared Memory & Synchronization

```javascript
import { shared, sync, spawn, join } from "native-threads";

const counter = new shared.Int(100);
const mutex = new shared.Mutex();
const rwLock = new sync.RWLock();
const sem = new sync.Semaphore(4);

// Spawns native thread attached to shared memory & mutex
const h = spawn(counter, mutex);
await join([h]);
```

## Setup & Build

### Requirements

- Node.js 24 or newer.
- CMake and a working native C++ toolchain (Clang/GCC/MSVC).
- WSL/Linux environment is supported for the compiled job library workflow.

### Installation & Addon Build

```bash
npm install
npm run build      # Builds the standalone native_threads.node addon
```

### Running Tests & Examples

```bash
# Run full benchmark and scenario test suite
npm test

# Run example demos
npm run example:simple
npm run example:complex
```