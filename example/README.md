# threaded Examples

This directory contains standalone example consumer projects demonstrating how to use `threaded`.

## Projects

- **[`simple/`](simple/)**: Minimal quickstart covering basic thread spawning, atomic counters, and simple TypeScript workers (`fib`, `sum`, `multiply`).
- **[`complex/`](complex/)**: Advanced pipeline featuring concurrent worker pools (primes, Mandelbrot, Monte Carlo Pi, N-Body physics), shared memory buffers/strings, and concurrency synchronization primitives (`RWLock`, `Semaphore`, `SpinLock`, `RecursiveMutex`).

## Running Examples

From repository root:

```bash
# Run simple example
npm run example:simple

# Run complex example
npm run example:complex
```