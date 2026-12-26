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
| `spawn()` call alone | 20 µs (96 µs) | 18 µs (46 µs) |
| Start a thread, run a job, get the result | 44 µs (137 µs) | 63 µs (160 µs) |
| The same, per job, 100 at a time | 28 µs (42 µs) | 48 µs (67 µs) |
| `worker_threads`: start a `Worker`, get a result | 20.8 ms (23.3 ms) | 20.6 ms (21.9 ms) |
| `worker_threads`: message a running `Worker` | 37 µs (160 µs) | 21 µs (46 µs) |

Starting a native thread costs about as much as messaging a `Worker` that is already running, and several hundred times less than starting one.

Loading these jobs takes about 0.5 seconds on Linux and 1.5 seconds on Windows when they need compiling, and under a millisecond when they are cached.

## Shared objects

The time one operation takes inside a job, with one thread using the object and with 8 threads competing for it. Same laptop as above:

| Operation | Linux, 1 thread | Linux, 8 threads | Windows, 1 thread | Windows, 8 threads |
| :--- | ---: | ---: | ---: | ---: |
| `SharedInt.add()` | 16 ns | 196 ns | 12 ns | 164 ns |
| `SharedArrayBuffer.getFloat64()` | 18 ns | 30 ns | 11 ns | 20 ns |
| `SharedArrayBuffer.int32()` element read | 0.5 ns | 0.7 ns | 0.5 ns | 0.7 ns |
| `SharedArrayBuffer.int32()` element write | 0.7 ns | 2.6 ns | 0.7 ns | 2.5 ns |
| `SharedArrayBuffer.read()`, 4 KiB | 123 ns | 728 ns | 127 ns | 812 ns |
| `SharedString.get()`, 32 characters | 111 ns | 780 ns | 170 ns | 842 ns |
| `SharedMutex` lock and unlock | 46 ns | 1577 ns | 31 ns | 835 ns |
| `SpinLock` lock and unlock | 45 ns | 1316 ns | 28 ns | 892 ns |

[Views](shared-memory.md#views) such as `int32()` are by far the fastest way to reach many elements. The figures are for reading or writing them in order; in random order, expect several nanoseconds each.

Competing for one object is far slower than using it alone: give threads separate parts of a buffer, and combine totals once at the end.

## Throughput

`npm run bench` runs the same TypeScript functions, from [`example/complex/workers.ts`](../example/complex/workers.ts), three ways: in plain JavaScript on V8, natively one job at a time, and natively with all 8 jobs in parallel. It also checks that all three produce identical results.

Each figure is the median of 3 runs after a warm-up. "vs. JS" compares 8 native threads with single-threaded JavaScript; "Scaling" compares them with one native thread.

### Intel Xeon Platinum 8488C

AWS `c7i.4xlarge` (8 cores, 16 threads), Ubuntu 24.04, Node.js 24.24.0, `scriptc` 0.6.0, clang 18:

| Workload (8 jobs) | JS (V8) | Native, 1 thread | Native, 8 threads | vs. JS | Scaling |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Monte Carlo pi (50M samples) | 1971 ms | 347 ms | 45 ms | **44.2x** | 7.8x |
| Recursive fib(38) | 2536 ms | 1401 ms | 181 ms | **14.0x** | 7.7x |
| MurmurHash3 (16M hashes) | 256 ms | 239 ms | 31 ms | **8.3x** | 7.8x |
| Object allocation (16M) | 43 ms | 51 ms | 7 ms | **6.4x** | 7.5x |
| Prime counting (1.5M) | 72 ms | 81 ms | 13 ms | **5.5x** | 6.2x |
| Pairwise distances (100 bodies) | 590 ms | 823 ms | 109 ms | **5.4x** | 7.6x |
| Cellular automata | 79 ms | 97 ms | 22 ms | **3.6x** | 4.4x |
| Mandelbrot (700x700) | 229 ms | 229 ms | 77 ms | **3.0x** | 3.0x |

### AWS Graviton3

AWS `c7g.2xlarge` (8 cores), same software:

| Workload (8 jobs) | JS (V8) | Native, 1 thread | Native, 8 threads | vs. JS | Scaling |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Monte Carlo pi (50M samples) | 2400 ms | 289 ms | 37 ms | **65.7x** | 7.9x |
| Recursive fib(38) | 4641 ms | 1238 ms | 156 ms | **29.8x** | 8.0x |
| Cellular automata | 111 ms | 84 ms | 11 ms | **10.3x** | 7.8x |
| Object allocation (16M) | 50 ms | 45 ms | 6 ms | **8.4x** | 7.6x |
| MurmurHash3 (16M hashes) | 204 ms | 287 ms | 36 ms | **5.6x** | 7.9x |
| Prime counting (1.5M) | 132 ms | 136 ms | 24 ms | **5.5x** | 5.7x |
| Pairwise distances (100 bodies) | 614 ms | 1023 ms | 128 ms | **4.8x** | 8.0x |
| Mandelbrot (700x700) | 273 ms | 269 ms | 91 ms | **3.0x** | 2.9x |

### Reading the results

- **Scaling is close to linear** when jobs are evenly sized. Mandelbrot and prime counting scale less because the slowest job determines the total time: split uneven work into more, smaller jobs.
- **On one thread, native code is often no faster than V8**, and sometimes slower: V8 is very good at small numeric loops. Recursion and the modulo of large numbers, which the Monte Carlo job relies on, gain the most. Expect the rest of the speedup to come from running on several threads.
