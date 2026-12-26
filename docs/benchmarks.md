# Benchmarks

| Command | Measures |
| :--- | :--- |
| `npm run bench` | [Throughput](#throughput) of CPU-bound jobs, compared with plain JavaScript |
| `npm run bench:latency` | [Latency](#latency) of starting jobs, compared with `worker_threads` |
| `npm run bench:shared` | [Cost of shared objects](#shared-objects) inside jobs |

## Latency

These jobs only multiply two numbers, so the time is all overhead. Measured on an Intel Core i5-12450H laptop with Node.js 24, as median (99th percentile):

| Operation | Linux (WSL 2) | Windows 11 |
| :--- | ---: | ---: |
| `spawn()` call alone | 20 µs (97 µs) | 18 µs (49 µs) |
| Start a thread, run a job, get the result | 36 µs (149 µs) | 59 µs (131 µs) |
| The same, per job, 100 at a time | 28 µs (36 µs) | 41 µs (59 µs) |
| `worker_threads`: start a `Worker`, get a result | 20.0 ms (21.3 ms) | 20.3 ms (21.9 ms) |
| `worker_threads`: message a running `Worker` | 37 µs (155 µs) | 21 µs (79 µs) |

Starting a native thread costs about as much as messaging a `Worker` that is already running, and several hundred times less than starting one.

Loading jobs takes 2-4 seconds when they need compiling, and under a millisecond when they are cached.

## Shared objects

The time one operation takes inside a job, with one thread using the object and with 8 threads competing for it. Same laptop as above:

| Operation | Linux, 1 thread | Linux, 8 threads | Windows, 1 thread | Windows, 8 threads |
| :--- | ---: | ---: | ---: | ---: |
| `SharedInt.add()` | 23 ns | 226 ns | 18 ns | 222 ns |
| `SharedArrayBuffer.getFloat64()` | 25 ns | 52 ns | 23 ns | 42 ns |
| `SharedArrayBuffer.int32()` element read | 0.5 ns | 0.7 ns | 0.5 ns | 0.8 ns |
| `SharedArrayBuffer.int32()` element write | 0.9 ns | 2.5 ns | 0.9 ns | 2.7 ns |
| `SharedArrayBuffer.read()`, 4 KiB | 133 ns | 873 ns | 132 ns | 1103 ns |
| `SharedString.get()`, 32 characters | 166 ns | 852 ns | 234 ns | 1125 ns |
| `SharedMutex` lock and unlock | 56 ns | 1671 ns | 52 ns | 1075 ns |
| `SpinLock` lock and unlock | 63 ns | 874 ns | 48 ns | 993 ns |

[Views](shared-memory.md#views) such as `int32()` are by far the fastest way to reach many elements. The figures are for reading or writing them in order; in random order, expect several nanoseconds each.

Competing for one object is far slower than using it alone: give threads separate parts of a buffer, and combine totals once at the end.

## Throughput

`npm run bench` runs the same TypeScript functions, from [`example/complex/workers.ts`](../example/complex/workers.ts), three ways: in plain JavaScript on V8, natively one job at a time, and natively with all 8 jobs in parallel. It also checks that all three produce identical results.

Each figure is the median of 3 runs after a warm-up. "vs. JS" compares 8 native threads with single-threaded JavaScript; "Scaling" compares them with one native thread.

### Intel Xeon Platinum 8488C

AWS `c7i.4xlarge` (8 cores, 16 threads), Ubuntu 24.04, Node.js 24.24.0, clang 18:

| Workload (8 jobs) | JS (V8) | Native, 1 thread | Native, 8 threads | vs. JS | Scaling |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Recursive fib(38) | 2494 ms | 1421 ms | 178 ms | **14.0x** | 8.0x |
| Monte Carlo pi (50M samples) | 1949 ms | 1509 ms | 189 ms | **10.3x** | 8.0x |
| Pairwise distances (100 bodies) | 587 ms | 1211 ms | 152 ms | **3.9x** | 8.0x |
| Mandelbrot (700x700) | 226 ms | 228 ms | 77 ms | **2.9x** | 3.0x |
| Prime counting (1.5M) | 71 ms | 189 ms | 32 ms | **2.2x** | 5.9x |
| Object allocation (16M) | 43 ms | 175 ms | 22 ms | **2.0x** | 8.0x |
| MurmurHash3 (16M hashes) | 256 ms | 1743 ms | 219 ms | **1.2x** | 8.0x |
| Cellular automata | 79 ms | 2229 ms | 282 ms | **0.3x** | 7.9x |

### AWS Graviton3

AWS `c7g.2xlarge` (8 cores), same software:

| Workload (8 jobs) | JS (V8) | Native, 1 thread | Native, 8 threads | vs. JS | Scaling |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Recursive fib(38) | 4667 ms | 1261 ms | 158 ms | **29.4x** | 8.0x |
| Monte Carlo pi (50M samples) | 2404 ms | 1572 ms | 197 ms | **12.2x** | 8.0x |
| Prime counting (1.5M) | 132 ms | 213 ms | 37 ms | **3.5x** | 5.7x |
| Pairwise distances (100 bodies) | 612 ms | 1499 ms | 188 ms | **3.3x** | 8.0x |
| Mandelbrot (700x700) | 273 ms | 269 ms | 91 ms | **3.0x** | 2.9x |
| Object allocation (16M) | 50 ms | 228 ms | 29 ms | **1.7x** | 7.9x |
| MurmurHash3 (16M hashes) | 204 ms | 1630 ms | 204 ms | **1.0x** | 8.0x |
| Cellular automata | 111 ms | 1777 ms | 222 ms | **0.5x** | 8.0x |

### Reading the results

- **Scaling is close to linear** when jobs are evenly sized. Mandelbrot and prime counting scale less because the slowest job determines the total time: split uneven work into more, smaller jobs.
- **Single-threaded native code is often slower than V8.** V8 specializes integer code, whereas compiled jobs keep every number as a 64-bit float. Modulo and bitwise operators suffer most, so workloads dominated by them (hashing, cellular automata) may not benefit at all.
