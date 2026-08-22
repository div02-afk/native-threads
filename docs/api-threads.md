# Thread & Job Execution API

The thread execution layer manages thread lifecycles, parameter passing, asynchronous joining, and result extraction.

---

## `spawn(jobName, ...args)`

Spawns a native OS thread (`std::thread`) dedicated to running a compiled TypeScript job function.

Accepts numeric parameters and shared primitive inputs (`SharedInt`, `SharedArrayBuffer`, `SharedString`, `SharedMutex`, `RWLock`, `Semaphore`, `RecursiveMutex`, `SpinLock`), as variadic arguments or an argument array.

### Signatures

```typescript
function spawn(jobName: string, ...args: SpawnInput[]): ThreadHandle;
function spawn(jobName: string, args: SpawnInput[]): ThreadHandle;
```

### Parameters

- `jobName` (`string`): The name of the registered TypeScript job function.
- `...args` (`SpawnInput[]`): Numeric arguments and/or shared primitive instances matching the target function's arity.

### Returns

- `ThreadHandle`: An opaque reference to the spawned native thread.

### Throws

- `RangeError`: If `jobName` is not registered or no job library is loaded.
- `TypeError`: If `jobName` is not a string, argument count does not match arity, or arguments are not numbers/shared primitives.

### Example

```javascript
import { spawn, SharedInt, SharedArrayBuffer } from "native-threads";

// 1. Spawning with numeric arguments
const h1 = spawn("fib", 40);

// 2. Spawning with shared atomic counter & buffer
const counter = new SharedInt(10);
const buffer = new SharedArrayBuffer(1024);
const h2 = spawn("sum", counter, 50);

// 3. Spawning with an argument array
const h3 = spawn("multiply", [7, 8]);
```

---

## `join(handles)`

Asynchronously awaits completion of an array of `ThreadHandle`s on libuv's thread pool without blocking the Node.js event loop.

### Signature

```typescript
function join(handles: (ThreadHandle | null | undefined)[]): Promise<void>;
```

### Parameters

- `handles` (`Array<ThreadHandle | null | undefined>`): List of thread handles to wait for. Nullable elements are safely ignored.

### Returns

- `Promise<void>`: Resolves when all threads finish execution; rejects if a thread panicked.

### Example

```javascript
import { spawn, join } from "native-threads";

const h1 = spawn("countPrimes", 1, 500000);
const h2 = spawn("countPrimes", 500001, 1000000);

await join([h1, h2]);
console.log("All worker threads completed!");
```

---

## `threadResult(handle)`

Retrieves the numeric return value of a completed job thread.

### Signature

```typescript
function threadResult(handle: ThreadHandle): number | undefined;
```

### Parameters

- `handle` (`ThreadHandle`): The thread handle to inspect.

### Returns

- `number | undefined`: The return value of the job function, or `undefined` if not ready.

### Throws

- `Error`: If the native worker encountered a panic or unhandled exception during execution.
- `TypeError`: If `handle` is not a valid `ThreadHandle`.

### Example

```javascript
import { spawn, join, threadResult } from "native-threads";

const handle = spawn("fib", 20);
await join([handle]);

const result = threadResult(handle);
console.log("fib(20) =", result); // 6765
```
