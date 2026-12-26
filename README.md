# native-threads

Run TypeScript functions on real OS threads from Node.js. Exported functions are compiled to native code on first use with [`scriptc`](https://scriptc.dev), cached, and executed with `std::thread`, outside V8.

```bash
npm install native-threads
npm install --save-dev scriptc@0.6 # the compiler, only needed where jobs are compiled
```

See [Requirements](#requirements) for the other tools this needs.

## Quick start

Write jobs as plain TypeScript functions over numbers:

```typescript
// jobs.ts
export function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}
```

Load and run them:

```javascript
import { jobs, spawn, join, threadResult } from "native-threads";

jobs.load("./jobs.ts"); // compiles on first run and whenever the source changes

const handles = [spawn("fib", 38), spawn("fib", 39)];
await join(handles); // does not block the event loop

console.log(handles.map(threadResult)); // [39088169, 63245986]
```

An uncaught `throw` in a job rejects `join()` and leaves the process running.

## Sharing memory

Jobs can work on the same memory as each other and the main thread, and coordinate with locks:

```typescript
// jobs.ts
import type { SharedInt, SharedArrayBuffer } from "native-threads";

export function sumBlocks(next: SharedInt, total: SharedInt, data: SharedArrayBuffer): void {
  let sum = 0;
  for (let at = next.add(4096) - 4096; at < data.byteLength; at = next.add(4096) - 4096) {
    const block = data.read(at, 4096);
    for (let i = 0; i < block.length; i++) sum += block[i];
  }
  total.add(sum);
}
```

```javascript
const [next, total] = [new SharedInt(), new SharedInt()];
const data = new SharedArrayBuffer(1 << 20);
data.write(0, Buffer.alloc(1 << 20, 1));

await join([1, 2, 3, 4].map(() => spawn("sumBlocks", next, total, data)));
console.log(total.get()); // 1048576
```

See [Shared memory](docs/shared-memory.md) and [Synchronization](docs/synchronization.md).

## When to use it

Good fits are CPU-bound, numeric jobs that run for at least a few milliseconds. Most of the gain comes from using several threads: on a single one, V8 is about as fast for much code, although recursive and some floating-point jobs run several times faster natively. Check the [benchmarks](docs/benchmarks.md) and measure your own workload.

Current limitations:

- Jobs take up to 16 parameters, each a `number` or a shared object, and return `number` or `void`. Plain objects, arrays and strings cannot be passed.
- Jobs cannot use Node.js APIs.
- Each `spawn()` creates an OS thread (tens of microseconds) and starts from fresh module state.

## Requirements

| | |
| :--- | :--- |
| Node.js | 24 or newer |
| Installing | CMake 3.15+ and a C++17 compiler (GCC, Clang or MSVC) |
| Compiling jobs | `scriptc` 0.6, and `clang` on `PATH` (on Windows, [`zig`](https://ziglang.org/download/) instead) |

Installing builds the addon with an install script, which npm 11 lists as unreviewed, and which later versions will block. Approve it with `npm approve-scripts native-threads`. If it was blocked, run `npm rebuild native-threads` afterwards.

`scriptc` is a separate install because of its size, about 600 MB, and because applications can do without it: jobs that are already compiled load without `scriptc`, clang or zig. [Compile them before deploying](docs/api-jobs.md#deploying), or make `scriptc` a regular dependency to compile in production.

Jobs can be compiled on x64 and ARM64 Linux and macOS, and on x64 Windows. The first compilation on a Windows machine can take a minute or more, and longer on slow machines, while zig prepares its libraries.

## API

| Export | Alias | Description |
| :--- | :--- | :--- |
| [`spawn`](docs/api-threads.md#spawnjobname-args) | `threads.spawn`, `jobs.spawn` | Start a job on a new OS thread |
| [`join`](docs/api-threads.md#joinhandles) | `threads.join` | Wait for jobs without blocking the event loop |
| [`threadResult`](docs/api-threads.md#threadresulthandle) | `threads.result` | Read a finished job's return value |
| [`loadJobs`](docs/api-jobs.md#loadjobsjobpathormanifest-options) | `jobs.load` | Compile if needed, then load jobs |
| [`unloadJobs`](docs/api-jobs.md#unloadjobs) | `jobs.unload` | Clear the loaded jobs |
| [`getJobNames`](docs/api-jobs.md#getjobnames) | `jobs.names` | List loaded job names |
| [`getJobInfo`](docs/api-jobs.md#getjobinfo) | `jobs.info` | Map job names to metadata |
| [`buildJobSharedLibrary`](docs/api-jobs.md#buildjobsharedlibraryoptions) | `jobs.build` | Compile without loading |
| [`SharedInt`](docs/shared-memory.md#sharedint) | `shared.Int` | Atomic 64-bit integer |
| [`SharedArrayBuffer`](docs/shared-memory.md#sharedarraybuffer) | `shared.Buffer` | Byte buffer with reader-writer locking |
| [`SharedString`](docs/shared-memory.md#sharedstring) | `shared.String` | Lock-protected UTF-8 string |
| [`SharedMutex`](docs/synchronization.md#sharedmutex) | `sync.Mutex` | Mutual exclusion lock |
| [`RWLock`](docs/synchronization.md#rwlock) | `sync.RWLock` | Many readers or one writer |
| [`Semaphore`](docs/synchronization.md#semaphore) | `sync.Semaphore` | Counting semaphore |
| [`RecursiveMutex`](docs/synchronization.md#recursivemutex) | `sync.RecursiveMutex` | Re-entrant lock |
| [`SpinLock`](docs/synchronization.md#spinlock) | `sync.SpinLock` | Busy-waiting lock |

Both `import` and `require` work, and type definitions are included. See [Architecture](docs/architecture.md) for how it all fits together.

## Upgrading from 0.2

- **`scriptc` is no longer installed automatically.** Run `npm install --save-dev scriptc@0.6` where jobs are compiled.
- On Windows, compiling jobs needs `zig` instead of `clang`.
- Exported functions with unsupported signatures are reported as errors instead of skipped. Fix them, or remove their `export`.
- Releasing a lock that is not held throws, and so do out-of-range and wrongly typed values passed to shared objects.
- Jobs are not loaded automatically after `unloadJobs()`.
- `loadJobs()` without arguments prefers `jobs.ts`, `workers.ts` and `src/jobs.ts` over `.native-threads/jobs.manifest.json`.

## Development

```bash
npm install           # also builds the addon
npm run build         # rebuild after changing C++
npm test
npm run typecheck
npm run bench         # throughput
npm run bench:latency
npm run bench:shared
npm run example:simple
npm run example:complex
```

## License

[MIT](LICENSE)
