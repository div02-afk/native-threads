# Multi-Threading Performance Benchmarks

`native-threads` includes a comprehensive multi-threading benchmark and scenario test suite measuring speedup factors across compute-heavy parallel workloads compared to single-threaded sequential JavaScript execution.

---

## Benchmark Scenarios & Results

Tested on AMD Ryzen / Intel Core with 8 worker threads across intensive CPU-bound tasks:

| Benchmark Scenario | Description | Sequential Time | `native-threads` (8 Threads) | Speedup Factor |
| :--- | :--- | :--- | :--- | :--- |
| **Prime Counting** | 1.5M number prime scanning | ~0.18s | ~0.04s | **~4.1x faster** |
| **Recursive Fibonacci** | `fib(39)` across 4 recursive trees | ~1.05s | ~0.30s | **~3.4x faster** |
| **Mandelbrot 2D Grid** | 700x700 fractal grid (1000 iter) | ~0.22s | ~0.07s | **~3.1x faster** |
| **Monte Carlo Pi** | 50M sample approximations | ~1.40s | ~0.27s | **~5.2x faster** |
| **Matrix Multiply Trace** | Dense floating-point GEMM (250x250 x 4) | ~0.003s | ~0.001s | **~2.7x faster** |
| **N-Body Physics** | 100-body gravitational simulations | ~0.57s | ~0.17s | **~3.4x faster** |
| **MurmurHash3 Avalanche** | 16M 32-bit bitwise mixing passes | ~1.60s | ~0.32s | **~5.0x faster** |
| **1D Cellular Automata** | 150,000 evolution steps (Rule 30/110) | ~2.50s | ~0.76s | **~3.3x faster** |
| **TS Object Inits** | 8 Million object allocations | ~0.18s | ~0.04s | **~4.4x faster** |
| **Mass Fan-Out / Fan-In** | 128 concurrent OS threads | — | ~0.01s | **Instant Join** |

---

## Running the Benchmark Suite

To run the complete benchmark suite locally:

```bash
npm test
```
