# Dynamic Job Management & JIT Compilation API

The `jobs.*` namespace provides dynamic compilation, caching, inspection, and lifecycle management for TypeScript worker jobs.

---

## `loadJobs(jobPathOrManifest?, options?)`

Compiles and dynamically loads TypeScript jobs into the native runtime.

### Signature

```typescript
function loadJobs(
  jobPathOrManifest?: string | JobManifest,
  options?: LoadJobsOptions
): boolean;
```

### Supported Inputs

- **`.ts` file or directory**: Checks source hash; auto-compiles with `scriptc` $\rightarrow$ `clang` into `.native-threads/` if modified, then loads.
- **`.json` manifest**: Loads precompiled shared library referenced in the manifest.
- **`.so` / `.dll` / `.dylib` binary**: Loads precompiled binary alongside companion manifest.
- **Omitted (`undefined`)**: Automatically discovers default `jobs.ts` or `workers.ts` in cwd.

### Options (`LoadJobsOptions`)

- `outputDir` (`string`): Output directory for build artifacts (default: `.native-threads`).
- `force` (`boolean`): Force recompilation even if source files haven't changed (default: `false`).
- `verbose` (`boolean`): Enable verbose compiler and linker logging (default: `false`).
- `libraryPath` (`string`): Custom binary path when using object manifests.

### Returns

- `boolean`: `true` if loaded successfully.

---

## `unloadJobs()`

Unloads the currently loaded job shared library from memory and clears the registry.

```typescript
function unloadJobs(): void;
```

---

## `getJobNames()`

Returns an array of all currently registered and callable job function names.

```typescript
function getJobNames(): string[];
```

**Returns:** `string[]` — e.g. `["fib", "countPrimes", "monteCarloPi"]`.

---

## `getJobInfo()`

Returns a metadata dictionary mapping registered job names to their function arity.

```typescript
function getJobInfo(): Record<string, { arity: number }>;
```

**Returns:** `Record<string, { arity: number }>` — e.g. `{ fib: { arity: 1 }, sum: { arity: 2 } }`.

---

## `buildJobSharedLibrary(options?)`

Compiles a TypeScript source file into a shared library binary and manifest without loading it into the runtime.

```typescript
function buildJobSharedLibrary(options?: LoadJobsOptions & { inputPath?: string }): {
  libraryPath: string;
  manifest: JobManifest;
  cached: boolean;
};
```

---

## TypeScript Job Rules & Supported Types

Functions exported in your TypeScript job file are compiled directly to native C ABI functions.

### 1. Supported Types
Parameters and return values must be `number` (which compiles to native 64-bit float `double` / `f64`).

### 2. Pure Compute Execution
Job functions execute on native OS threads outside V8. They cannot access Node.js globals (`process`, `fs`, `console`) or DOM APIs.

### 3. Arity Validation
[`spawn()`](api-threads.md#spawn) strictly validates argument counts against the function's exported parameter list.

### Example Valid Job File (`jobs.ts`)

```typescript
export function square(x: number): number {
  return x * x;
}

export function gcd(a: number, b: number): number {
  while (b !== 0) {
    const t = b;
    b = a % b;
    a = t;
  }
  return a;
}
```
