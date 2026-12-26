# Running jobs

## `spawn(jobName, ...args)`

Starts a job on a new OS thread and returns an opaque handle.

```typescript
function spawn(jobName: string, ...args: SpawnInput[]): ThreadHandle;
function spawn(jobName: string, args: SpawnInput[]): ThreadHandle;
```

```javascript
const a = spawn("fib", 40);
const b = spawn("multiply", [7, 8]);
const c = spawn("fib", new SharedInt(20)); // receives 20
```

Arguments are numbers or [shared objects](shared-memory.md#passing-shared-objects-to-jobs). Every job starts with fresh module-level state.

Throws:

- `RangeError` if no job with that name is loaded.
- `TypeError` if the number or types of the arguments are wrong.
- `Error` if the operating system cannot create a thread.

`spawn()` does not limit concurrency. For large batches, keep the number of running jobs close to `os.availableParallelism()`.

A running job does not keep the process alive unless it is being joined.

## `join(handles)`

Waits for every job to finish, without blocking the event loop or occupying a libuv worker.

```typescript
function join(handles: (ThreadHandle | null | undefined)[]): Promise<void>;
```

If any job threw, the promise rejects with the error of the first such job in the array, after all of them have finished. `null` and `undefined` entries are ignored, and a handle can be joined more than once.

```javascript
const handles = [spawn("countPrimes", 1, 500000), spawn("countPrimes", 500001, 1000000)];
await join(handles);
const total = handles.map(threadResult).reduce((a, b) => a + b);
```

## `threadResult(handle)`

```typescript
function threadResult(handle: ThreadHandle): number | undefined;
```

Returns the job's result, or `undefined` if it is still running or returns `void`. Throws the job's error if it failed.
