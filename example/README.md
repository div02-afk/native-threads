# native-threads Examples

This directory contains standalone example consumer projects demonstrating how to use `native-threads`.

## Projects

- **[`simple/`](simple/)**: Minimal quickstart covering basic thread spawning, atomic counters, and simple TypeScript workers (`fib`, `sum`, `multiply`).
- **[`complex/`](complex/)**: Advanced pipeline featuring concurrent worker pools (primes, Mandelbrot, Monte Carlo Pi, N-Body physics), shared memory buffers/strings, and concurrency synchronization primitives (`RWLock`, `Semaphore`, `SpinLock`, `RecursiveMutex`).

## Building & Running Examples

The native addon statically links the compiled TypeScript workers. When switching between example worker sets, generate the registry for that example and build:

### Running Simple Example

```bash
# 1. Generate and build simple workers
npm run generate:workers:simple
npm run build

# 2. Run the simple demo
npm run example:simple
```

### Running Complex Example

```bash
# 1. Generate and build complex workers (default)
npm run generate:workers:complex
npm run build

# 2. Run the complex pipeline demo
npm run example:complex
```