# Simple Example

A minimal quickstart project demonstrating how to use `native-threads`.

## What it demonstrates

1. **Worker Reflection**: Introspecting registered TypeScript worker functions (`getWorkerNames`, `getWorkerInfo`).
2. **Worker Execution**: Spawning native OS worker threads running compiled TypeScript workers (`spawnTs`, `join`, `threadResult`).
3. **Shared Memory**: Using atomic counters (`SharedInt`) and synchronization (`SharedMutex`).

## Building & Running

1. Generate the simple worker definitions and build the native addon (from the repository root):

```bash
npm run generate:workers:simple
npm run build
```

2. Run the simple example:

```bash
# From repository root
npm run example:simple

# Or from this directory
npm start
```
