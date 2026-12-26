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
3. If a source imports `native-threads`, copies of the sources are compiled instead, with that import pointing at [`src/job_runtime.ts`](../src/job_runtime.ts): the same classes, written for compiled code.
4. `scriptc` compiles the entry module to a static archive, which `clang` links into a shared library.
5. The library is published as `jobs-<hash>.<ext>` next to `jobs.manifest.json`. The hash is part of the name because platform loaders return the already-loaded image when the same path is opened twice.

Builds happen in a private temporary directory and are published with renames, so processes can build the same jobs concurrently.

## Execution ([`src/`](../src/))

- `job_registry` owns the loaded library. Each running job holds a reference to it, so unloading or replacing it never unmaps code that is executing.
- `jobs` implements loading and `spawn()`. Each job runs on its own thread, with its own instance of the `scriptc` runtime.
- `threads` implements `join()` and `threadResult()`. The last job to finish settles the promise through a thread-safe function, so nothing waits on the libuv thread pool.
- `shared_state` implements the shared data types and locks, independently of Node.js. `shared_types` wraps them for JavaScript.
- `job_bridge` gives a running job access to its shared arguments. Compiled code only holds the position of each argument, and calls back into the bridge to use it. Views are the exception: [`src/job_library`](../src/job_library/) hooks the allocation of typed arrays in `scriptc`'s runtime, so that one can use a shared buffer's memory. This depends on the exact `scriptc` version, so check it when upgrading: if the hook no longer applies, creating a view throws. The bridge also tracks the locks the job holds, and releases them when it ends.

Compiled code cannot unwind: by default, an uncaught error aborts the process. The addon registers a handler for each job that jumps back to the thread's entry point and records the message, which `join()` reports. Memory still held by the failed job is not reclaimed.
