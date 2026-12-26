// Compile-time checks for index.d.ts (`npm run typecheck`); never executed.
import nt, { jobs, join, shared, spawn, sync, threadResult, SharedInt, type ThreadHandle } from "../index.js";

const counter: SharedInt = new shared.Int(1);
const handle: ThreadHandle = spawn("job", 1, counter, new sync.RWLock());
spawn("job", [1, counter]);
const done: Promise<void> = join([handle, null, undefined]);
const result: number | undefined = threadResult(handle);
const info: Record<string, { arity: number }> = jobs.info();
const cached: boolean = jobs.build({ inputPath: "jobs.ts" }).cached;
const mutex: InstanceType<typeof nt.SharedMutex> = new sync.Mutex();
const bytes: Buffer = new shared.Buffer(8).read(0, 8);
const element: number = new shared.Buffer(8).getFloat64(0);
const view: Float64Array = new shared.Buffer(8).float64();

// @ts-expect-error strings are not job arguments
spawn("job", "text");
// @ts-expect-error handles are opaque
join([{}]);
// @ts-expect-error byteLength is read-only
new shared.Buffer(8).byteLength = 1;

export { bytes, cached, done, element, info, mutex, result, view };
