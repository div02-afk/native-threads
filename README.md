# threaded

`threaded` is a Node.js native addon built with N-API and CMake. It exposes a small set of thread helpers and shared synchronization/data primitives for exercising native concurrency from JavaScript.

## Features

- `spawn` and `join` for creating and joining native worker threads.
- `spawnTs` and `threadResult` for running compiled TypeScript workers through the native worker registry.
- Shared native wrappers for `SharedInt`, `SharedArrayBuffer`, `SharedString`, and `SharedMutex`.
- Synchronization primitives for `RWLock`, `Semaphore`, `RecursiveMutex`, and `SpinLock`.
- A small example consumer project in [`example/`](example/) that uses the built addon.

## Setup

### Requirements

- Node.js 24 or newer.
- CMake and a working native build toolchain.
- WSL/Linux is the supported runtime for the current native binary workflow.

### Install

```bash
npm install
```

### Build

```bash
npm run build
```

### Build the scriptc workers

```bash
npm run build:workers
```

### Run tests

```bash
npm test
```

## Example project

The [`example/`](example/) directory is a small consumer project that loads the addon from the root build output.

- `node example/index.js` runs a short demo.
- `node example/test.js` runs the integration suite from the example project.

## Current limitations

- The native addon currently runs in WSL/Linux; Windows execution is not supported for the checked-in binary workflow.
- The example and test entrypoints depend on the addon already being built in `build/Release/`.
- The addon surface is intentionally small and focused on the existing thread and shared-data scenarios covered by the test suite.