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

### Generating & Building Workers

Generate the `scriptc` profile and C++ registry mapping from the worker definitions:

```bash
# Generate from default complex workers (or pass --dir / --file)
npm run generate:workers

# Generate from simple example workers
npm run generate:workers:simple

# Build compiled worker archive with scriptc
npm run build:workers
```

### Compiling Native Addon

```bash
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