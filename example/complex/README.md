# Complex Example

An advanced multi-threading architecture showcase demonstrating high-performance compute worker pools, shared memory structures, and concurrency synchronization primitives.

## What it demonstrates

1. **Parallel Worker Pool**: Spawning 8 concurrent OS threads executing compute-heavy algorithms:
   - Prime number range counting (`countPrimes`)
   - Monte Carlo Pi approximation (`monteCarloPi`)
   - 2D Mandelbrot fractal escape iterations (`mandelbrotRegion`)
   - N-Body physics simulation (`nBodySimulation`)
   - Dense Matrix multiplication trace (`matrixMultiplyTrace`)
2. **Shared Memory Data Structures & Worker Integration**:
   - `SharedInt`: Lock-free atomic 64-bit integer operations and job input integration (`spawn("fib", fibCounter)`, `spawn("sum", [counter, 200])`)
   - `SharedArrayBuffer`: Zero-copy binary buffer shared across threads with reader-writer locking
   - `SharedString`: Thread-safe UTF-8 string container
3. **Advanced Concurrency Primitives**:
   - `RWLock`: Shared readers / single exclusive writer lock
   - `Semaphore`: Counting resource pool for concurrency throttling
   - `RecursiveMutex`: Nested re-entrant thread mutex
   - `SpinLock`: Low-latency busy-wait atomic lock

## Running

From the repository root:

```bash
npm run example:complex
```

Or from within this directory:

```bash
npm start
```
