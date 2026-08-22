# Core Architecture & JIT Lifecycle

`native-threads` achieves near-native multithreading performance by transpiling pure TypeScript compute jobs to native C, linking them into dynamic shared libraries, and executing them on dedicated OS threads (`std::thread`) via Node-API.

---

## Architectural Workflow

```mermaid
graph LR
    A["TypeScript Source<br>(jobs.ts)"] --> B["scriptc Profile<br>(C Transpilation)"]
    B --> C["Shared Library<br>(.so / .dll / .dylib)"]
    C --> D["JobRegistry<br>(Native Addon)"]
    D --> E["Native OS Threads<br>(std::thread)"]
    E --> F["Promise & Return Value"]
```

---

## Execution Stages

### 1. Content Hashing & Change Detection
- Computes a cryptographic SHA-256 hash of the target TypeScript source code.
- If the hash matches an existing compiled binary in `.native-threads/`, compilation is skipped and the cached library is loaded immediately in milliseconds.

### 2. Transpilation & Native Compilation
- **Transpilation**: Uses `@scriptc/compiler` to transpile exported TypeScript functions into optimized ANSI C code.
- **Compilation & Linking**: Invokes the platform C compiler toolchain (`clang` or `gcc`) to generate a shared library (`.so` on Linux, `.dll` on Windows, `.dylib` on macOS) exporting the C ABI symbols.

### 3. Dynamic Runtime Loading
- Dynamically loads the shared library into the active Node.js process using native `dlopen` / `dlsym` (POSIX) or `LoadLibrary` / `GetProcAddress` (Windows).
- Function pointers and arity metadata are registered into the native [`JobRegistry`](../src/job_registry.h).

### 4. Zero-Copy Thread Execution
- When [`spawn(jobName, ...args)`](api-threads.md#spawn) is called, arguments (numeric values and/or shared primitive pointers) are forwarded to a newly spawned `std::thread`.
- Compute executes directly on native hardware outside the V8 isolate.
- Completion and numeric return values or errors are routed asynchronously to JavaScript promises via libuv worker threads without blocking the event loop.
