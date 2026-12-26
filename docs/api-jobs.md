# Loading and compiling jobs

## Writing jobs

Every exported function in a job file becomes a job. Signatures are checked when the file is compiled:

- Up to 16 parameters, each a `number` or a [shared object](shared-memory.md#passing-shared-objects-to-jobs).
- Returns `number` or `void`.
- No `async`, generator or generic functions, and no optional, default, rest or destructured parameters.

Both `export function` and `export const name = (...) => ...` work. Non-exported functions are unrestricted, and jobs can import helpers from other TypeScript files. Jobs run outside V8, so Node.js APIs are not available to them.

```typescript
export function gcd(a: number, b: number): number {
  while (b !== 0) {
    const t = b;
    b = a % b;
    a = t;
  }
  return a;
}
```

## `loadJobs(jobPathOrManifest?, options?)`

Loads jobs, replacing any that are already loaded. Returns `true`, or throws if compilation or loading fails.

```typescript
function loadJobs(jobPathOrManifest?: string | JobManifest, options?: LoadJobsOptions): boolean;
```

| Input | Behaviour |
| :--- | :--- |
| `.ts` file | Compiled if it, or anything it imports, has changed |
| Directory | Uses `jobs.ts` or `workers.ts` if present, otherwise every `.ts` file in it |
| `.json` manifest | Loads the prebuilt library it refers to |
| `.so`, `.dll`, `.dylib` | Loads the library using the manifest next to it |
| Manifest object | Loads `options.libraryPath`, or the manifest's `library` |
| Omitted | Uses the first of `jobs.ts`, `workers.ts`, `src/jobs.ts` and `.native-threads/jobs.manifest.json` in the working directory |

| Option | Default | Description |
| :--- | :--- | :--- |
| `outputDir` | `.native-threads` next to the source | Where build output is stored |
| `force` | `false` | Recompile even if nothing changed |
| `verbose` | `false` | Show compiler output |
| `libraryPath` | | Library to use with a manifest object |

If `spawn()`, `getJobNames()` or `getJobInfo()` is called before anything has been loaded or unloaded, jobs are loaded as if by `loadJobs()` with no arguments.

Jobs can be reloaded at any time. Threads that are already running finish with the code they started with.

## `unloadJobs()`

Clears the loaded jobs. The library stays mapped until jobs still running from it have finished.

## `getJobNames()`

Returns the names of the loaded jobs, in source order: `["fib", "gcd"]`.

## `getJobInfo()`

Returns metadata by job name: `{ fib: { arity: 1 }, gcd: { arity: 2 } }`.

## `buildJobSharedLibrary(options?)`

Compiles jobs without loading them.

```typescript
function buildJobSharedLibrary(options?: {
  inputPath?: string; // default: "jobs.ts"
  outputDir?: string; // default: ".native-threads" in the working directory
  force?: boolean;
  verbose?: boolean;
}): { libraryPath: string; manifest: JobManifest; cached: boolean };
```

`cached` is `true` if an existing build was up to date.

## Deploying

Production machines need neither `scriptc` nor its tools if the jobs are compiled beforehand, on the same operating system and CPU architecture:

1. Compile in a build step, while development dependencies are installed:

   ```bash
   node -e 'require("native-threads").jobs.build({ inputPath: "src/jobs.ts", outputDir: "src/.native-threads" })'
   ```

2. Deploy the output directory together with the sources, without development dependencies.

`jobs.load("./src/jobs.ts")` then uses that build, and throws if the sources have changed since. To leave out the sources, load `src/.native-threads/jobs.manifest.json` instead.
