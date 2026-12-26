# native-threads Examples

This directory contains standalone example consumer projects demonstrating how to use `native-threads`.

## Projects

- **[`simple/`](simple/)**: Minimal quickstart covering basic thread spawning, atomic counters (`SharedInt`), synchronization (`SharedMutex`), and simple TypeScript workers (`fib`, `sum`, `multiply`).
- **[`complex/`](complex/)**: Advanced compute pipeline featuring 8-way concurrent worker pools (primes, Mandelbrot, Monte Carlo Pi, N-Body physics, matrix multiplication), shared memory buffers/strings, and concurrency synchronization primitives (`RWLock`, `Semaphore`, `SpinLock`, `RecursiveMutex`).

## Running Examples

Workers are compiled and cached on demand when `jobs.load('./workers.ts')` is called, which requires `scriptc` and a few tools (see [Requirements](../README.md#requirements)).

### Running Simple Example

```bash
# From repository root
npm run example:simple

# Or from example/simple directory
cd example/simple
npm start
```

### Running Complex Example

```bash
# From repository root
npm run example:complex

# Or from example/complex directory
cd example/complex
npm start
```