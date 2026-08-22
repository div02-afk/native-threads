# Simple Example

A minimal quickstart project demonstrating how to use `threaded`.

## What it demonstrates

1. **Worker Reflection**: Introspecting registered TypeScript worker functions (`getWorkerNames`, `getWorkerInfo`).
2. **Worker Execution**: Spawning native OS worker threads running compiled TypeScript workers (`spawnTs`, `join`, `threadResult`).
3. **Shared Memory**: Using atomic counters (`SharedInt`) and synchronization (`SharedMutex`).

## Running

From the repository root:

```bash
npm run example:simple
```

Or from this directory:

```bash
npm start
```
