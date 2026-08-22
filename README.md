# threaded

`threaded` is a high-performance Node.js native addon built with N-API and CMake. It provides native OS thread management, lock-free and synchronized shared memory structures, concurrency synchronization primitives, and automated compilation of TypeScript worker tasks via `scriptc`.

## Features

- **Native OS Threading**: `spawn` and `join` for creating and asynchronously joining native worker threads.
- **Compiled TypeScript Workers**: `spawnTs` and `threadResult` for running AOT-compiled TypeScript worker functions on isolated OS threads.
- **Dynamic Worker Resolution**: Automatically scans and resolves exported TypeScript worker functions from any specified directory or file at build time, generating the `scriptc` profile and C++ dispatch registry without manual boilerplate.
- **Worker Reflection**: `getWorkerNames` and `getWorkerInfo` for introspecting available compiled worker functions and arities at runtime.
- **Shared Data Types**: Thread-safe wrappers for `SharedInt`, `SharedArrayBuffer`, and `SharedString`.
- **Synchronization Primitives**: High-performance concurrency primitives including `SharedMutex`, `RWLock`, `Semaphore`, `RecursiveMutex`, and `SpinLock`.
- **Full TypeScript Type Definitions**: First-class type definitions provided in `index.d.ts`.
- **Modular Examples**: Includes standalone consumer example projects in [`example/simple/`](example/simple/) and [`example/complex/`](example/complex/).

## Repository Structure

```
threaded/
├── src/                          # Core native library implementation
│   ├── addon.cpp                 # N-API module entry & symbol exports
│   ├── threads.cpp / threads.h   # ThreadHandle, spawn, spawnTs, join implementation
│   ├── shared_types.cpp / .h     # Shared memory & synchronization primitives
│   ├── worker_registry.h         # C++ worker function dispatch table interface
│   ├── worker_registry.generated.cpp # Generated C++ worker dispatch registry
│   ├── generate_workers.js       # Configurable TypeScript worker parser & generator
│   └── index.d.ts                # TypeScript type declarations
├── example/                      # Example consumer projects
│   ├── simple/                   # Minimal quickstart project
│   │   ├── workers.ts            # Simple TypeScript worker functions (fib, sum, multiply)
│   │   ├── index.js              # Minimal usage demonstration
│   │   └── package.json
│   └── complex/                  # Advanced multi-threaded pipeline
│       ├── workers.ts            # Compute-heavy workers (primes, fractals, physics, hashing)
│       ├── index.js              # Advanced concurrency showcase
│       └── package.json
├── test/                         # Test suite
│   └── multithread_scenarios.js  # Multi-threaded benchmark & scenario suite
├── CMakeLists.txt                # Native build configuration
├── index.js                      # Main package entrypoint
├── index.d.ts                    # Root TypeScript type declarations
└── package.json
```

## Setup & Build

### Requirements

- Node.js 24 or newer.
- CMake and a working native C++ toolchain (Clang/GCC/MSVC).
- WSL/Linux is the supported runtime for the compiled worker library workflow.

### Installation

```bash
npm install
```

### Full Build (Includes Worker Generation & Compilation)

Running `npm run build` executes an end-to-end build:

1. **Automatic Worker Generation**: CMake detects worker changes and runs `src/generate_workers.js` to create `.scriptc/scriptc.workers.json` and `src/worker_registry.generated.cpp`.
2. **Worker Compilation**: Compiles the worker profile with `scriptc` into `.scriptc/workers.lib.a`.
3. **Addon Compilation**: Compiles all native C++ sources and links `.scriptc/workers.lib.a` into `build/Release/threaded.node`.

```bash
npm run build
```

### Targeting Specific Example Workers

By default, the build targets the comprehensive [`example/complex/workers.ts`](example/complex/workers.ts). You can switch target worker directories before building:

```bash
# Target simple example workers (fib, sum, multiply)
npm run generate:workers:simple
npm run build

# Target complex example workers (default: all math, simulation, and benchmark workers)
npm run generate:workers:complex
npm run build

# Target custom directory or file
node src/generate_workers.js --dir path/to/workers_dir
npm run build
```

### Individual Build Steps

If you want to run stages individually:

```bash
# 1. Regenerate profile and C++ registry only
npm run generate:workers

# 2. Compile worker archive (.scriptc/workers.lib.a)
npm run build:workers

# 3. Compile C++ addon (cmake-js compile)
npm run build
```

### Running Tests

```bash
npm test
```

## Running Examples

```bash
# Run the simple quickstart example
npm run example:simple

# Run the advanced complex pipeline example
npm run example:complex
```