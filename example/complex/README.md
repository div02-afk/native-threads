# Complex Example

An advanced multi-threading architecture showcase demonstrating high-performance compute worker pools, shared memory structures, and synchronization primitives.

## What it demonstrates

1. **Parallel Worker Pool**: Spawning 8 concurrent OS threads executing compute-heavy algorithms:
   - Prime number range counting (`countPrimes`)
   - Monte Carlo Pi approximation (`monteCarloPi`)
   - 2D Mandelbrot fractal escape iterations (`mandelbrotRegion`)
   - N-Body physics simulation (`nBodySimulation`)
   - Matrix multiplication trace (`matrixMultiplyTrace`)
2. **Shared Memory Data Structures**:
   - `SharedInt`: Lock-free atomic integer operations
   - `SharedArrayBuffer`: Zero-copy binary buffer shared across threads
   - `SharedString`: Thread-safe UTF-8 string container
3. **Advanced Concurrency Primitives**:
   - `RWLock`: Shared readers / single exclusive writer lock
   - `Semaphore`: Counting resource pool
   - `RecursiveMutex`: Nested re-entrant thread mutex
   - `SpinLock`: Low-latency busy-wait atomic lock

## Building & Running

1. Generate the complex worker definitions and build the native addon (from the repository root):

```bash
npm run generate:workers:complex
npm run build
```

2. Run the complex example:

```bash
# From repository root
npm run example:complex

# Or from this directory
npm start
```
