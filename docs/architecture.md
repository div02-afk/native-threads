# Architecture

```mermaid
graph LR
    A["jobs.ts"] -->|scriptc| B["static archive"]
    B -->|clang| C["shared library<br>+ manifest"]
    C -->|dlopen / LoadLibrary| D["JobRegistry"]
    D -->|spawn| E["std::thread"]
    E -->|join| F["Promise"]
```

## Compilation ([`src/job_compiler.js`](../src/job_compiler.js))

1. The job files and everything they import are hashed, together with the platform, CPU architecture and `scriptc` version. If the manifest in the output directory has the same hash, its library is reused.
2. Exported signatures are parsed, and an entry module that forwards to them is generated.
3. `scriptc` compiles the entry module to a static archive, which `clang` links into a shared library.
4. The library is published as `jobs-<hash>.<ext>` next to `jobs.manifest.json`. The hash is part of the name because platform loaders return the already-loaded image when the same path is opened twice.

Builds happen in a private temporary directory and are published with renames, so processes can build the same jobs concurrently.

## Execution ([`src/`](../src/))

- `job_registry` owns the loaded library. Each running job holds a reference to it, so unloading or replacing it never unmaps code that is executing.
- `jobs` implements loading and `spawn()`. Each job runs on its own thread, with its own instance of the `scriptc` runtime.
- `threads` implements `join()` and `threadResult()`. The last job to finish settles the promise through a thread-safe function, so nothing waits on the libuv thread pool.
- `shared_types` implements the shared data types and locks.

Compiled code cannot unwind: by default, an uncaught error aborts the process. The addon registers a handler for each job that jumps back to the thread's entry point and records the message, which `join()` reports. Memory still held by the failed job is not reclaimed.
