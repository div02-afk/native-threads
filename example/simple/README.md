# Simple Example

A minimal quickstart project demonstrating how to use `native-threads` with TypeScript workers, atomic integers, and mutual exclusion.

## What it demonstrates

1. **Dynamic Job Loading**: Compiling and loading worker definitions on demand (`jobs.load('./workers.ts')`).
2. **Worker Reflection**: Introspecting registered TypeScript worker functions (`jobs.names()`, `jobs.info()`).
3. **Parallel Execution**: Spawning native OS worker threads running compiled TypeScript functions (`spawn`, `join`, `threadResult`).
4. **Shared Memory & Worker Integration**: Passing the current value of an atomic counter (`SharedInt`) to a job (`spawn("sum", counter, 20)`).

## Running

From the repository root:

```bash
npm run example:simple
```

Or from within this directory:

```bash
npm start
```
