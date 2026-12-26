/**
 * Complex compute workers compiled by scriptc for native thread execution.
 * Includes CPU-bound algorithms, fractals, physics, hashing, and simulations.
 */

import type { SharedArrayBuffer, SharedInt } from "native-threads";

export function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

export function sum(from: number, to: number): number {
  let total = 0;
  for (let i = from; i <= to; i++) {
    total += i;
  }
  return total;
}

export function isPrime(n: number): number {
  if (n <= 1) return 0;
  if (n <= 3) return 1;
  if (n % 2 === 0 || n % 3 === 0) return 0;
  for (let i = 5; i * i <= n; i += 6) {
    if (n % i === 0 || n % (i + 2) === 0) return 0;
  }
  return 1;
}

export function countPrimes(from: number, to: number): number {
  let count = 0;
  for (let i = from; i <= to; i++) {
    if (isPrime(i) === 1) {
      count++;
    }
  }
  return count;
}

export function collatzSteps(n: number): number {
  let steps = 0;
  let val = n;
  while (val > 1) {
    if (val % 2 === 0) {
      val = val / 2;
    } else {
      val = 3 * val + 1;
    }
    steps++;
  }
  return steps;
}

export function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y !== 0) {
    let temp = y;
    y = x % y;
    x = temp;
  }
  return x;
}

export function powerMod(base: number, exp: number, mod: number): number {
  let res = 1;
  let b = base % mod;
  let e = exp;
  while (e > 0) {
    if (e % 2 === 1) {
      res = (res * b) % mod;
    }
    e = (e - (e % 2)) / 2;
    b = (b * b) % mod;
  }
  return res;
}

export function mandelbrot(cr: number, ci: number, maxIter: number): number {
  let zr = 0;
  let zi = 0;
  let iter = 0;
  while (iter < maxIter && (zr * zr + zi * zi) <= 4.0) {
    let nextZr = zr * zr - zi * zi + cr;
    let nextZi = 2.0 * zr * zi + ci;
    zr = nextZr;
    zi = nextZi;
    iter++;
  }
  return iter;
}

export function mandelbrotRegion(
  crMin: number,
  crMax: number,
  ciMin: number,
  ciMax: number,
  width: number,
  height: number,
  maxIter: number
): number {
  let totalIters = 0;
  let crStep = (crMax - crMin) / width;
  let ciStep = (ciMax - ciMin) / height;
  for (let r = 0; r < height; r++) {
    let ci = ciMin + r * ciStep;
    for (let c = 0; c < width; c++) {
      let cr = crMin + c * crStep;
      totalIters += mandelbrot(cr, ci, maxIter);
    }
  }
  return totalIters;
}

/**
 * Renders the Mandelbrot set into a shared one-byte-per-pixel image. Threads
 * claim rows from a shared counter, so none sits idle while rows remain.
 * Returns the number of rows this thread rendered.
 */
export function renderMandelbrot(nextRow: SharedInt, image: SharedArrayBuffer, width: number, height: number): number {
  const pixels = new Uint8Array(width);
  let rows = 0;
  for (let row = nextRow.add(1) - 1; row < height; row = nextRow.add(1) - 1) {
    for (let column = 0; column < width; column++) {
      pixels[column] = mandelbrot(-2 + (3 * column) / width, -1.5 + (3 * row) / height, 255);
    }
    image.write(row * width, pixels);
    rows++;
  }
  return rows;
}

export function monteCarloPi(samples: number, seed: number): number {
  let inside = 0;
  let state = seed;
  for (let i = 0; i < samples; i++) {
    state = (state * 1664525 + 1013904223) % 4294967296;
    let x = (state % 10000) / 10000;
    state = (state * 1664525 + 1013904223) % 4294967296;
    let y = (state % 10000) / 10000;
    if (x * x + y * y <= 1.0) {
      inside++;
    }
  }
  return (4.0 * inside) / samples;
}

export function murmurHash3(val: number): number {
  let h = val ^ 0xdeadbeef;
  h = (h ^ (h >>> 16)) * 0x85ebca6b;
  h = (h ^ (h >>> 13)) * 0xc2b2ae35;
  h = h ^ (h >>> 16);
  return h >>> 0;
}

export function murmurHash3Bench(iterations: number, seed: number): number {
  let h = seed;
  for (let i = 0; i < iterations; i++) {
    h = murmurHash3(h + i);
  }
  return h;
}

export function matrixMultiplyTrace(size: number, seed: number): number {
  let trace = 0;
  for (let i = 0; i < size; i++) {
    let c_ii = 0;
    for (let k = 0; k < size; k++) {
      let a_ik = (seed + i * size + k) % 100;
      let b_ki = (seed * 3 + i * size + k) % 100;
      c_ii += a_ik * b_ki;
    }
    trace += c_ii;
  }
  return trace;
}

export function nBodySimulation(steps: number, numBodies: number, seed: number): number {
  let totalEnergy = 0;
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < numBodies; i++) {
      let xi = ((seed + i * 17 + s) % 1000) / 10.0;
      let yi = ((seed + i * 31 + s) % 1000) / 10.0;
      for (let j = i + 1; j < numBodies; j++) {
        let xj = ((seed + j * 17 + s) % 1000) / 10.0;
        let yj = ((seed + j * 31 + s) % 1000) / 10.0;
        let dx = xj - xi;
        let dy = yj - yi;
        let distSq = dx * dx + dy * dy + 1.0;
        let invDist = 1.0 / (distSq > 0 ? (distSq > 10000 ? 100 : (distSq < 1 ? 1 : distSq)) : 1.0);
        totalEnergy += invDist;
      }
    }
  }
  return totalEnergy;
}

export function cellularAutomata1D(rule: number, width: number, steps: number, seed: number): number {
  let activeCells = 0;
  let state = seed;
  for (let s = 0; s < steps; s++) {
    let nextState = 0;
    for (let i = 0; i < width; i++) {
      let left = (state >>> ((i - 1 + width) % width)) & 1;
      let center = (state >>> i) & 1;
      let right = (state >>> ((i + 1) % width)) & 1;
      let pattern = (left << 2) | (center << 1) | right;
      let bit = (rule >>> pattern) & 1;
      nextState = nextState | (bit << i);
      if (bit === 1) activeCells++;
    }
    state = nextState;
  }
  return activeCells;
}

export function objectCreationBench(count: number, seed: number): number {
  let totalScore = 0;
  for (let i = 0; i < count; i++) {
    let item = {
      id: i,
      x: ((seed + i * 13) % 500) / 5.0,
      y: ((seed + i * 29) % 500) / 5.0,
      score: ((seed + i * 37) % 100)
    };
    let meta = {
      weight: item.score * 1.5,
      dist: item.x * item.x + item.y * item.y,
      active: (item.id % 3 === 0) ? 1 : 0
    };
    if (meta.active === 1) {
      totalScore += meta.weight + meta.dist;
    }
  }
  return totalScore;
}

export function particleObjectInitBench(numParticles: number, steps: number, seed: number): number {
  let totalEnergy = 0;
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < numParticles; i++) {
      let p1 = {
        x: ((seed + i * 19 + s) % 1000) / 10.0,
        y: ((seed + i * 23 + s) % 1000) / 10.0,
        mass: (i % 5) + 1,
      };
      let p2 = {
        x: ((seed + (i + 1) * 19 + s) % 1000) / 10.0,
        y: ((seed + (i + 1) * 23 + s) % 1000) / 10.0,
        mass: ((i + 1) % 5) + 1,
      };
      let interaction = {
        dx: p2.x - p1.x,
        dy: p2.y - p1.y,
        combinedMass: p1.mass * p2.mass,
      };
      let distSq = interaction.dx * interaction.dx + interaction.dy * interaction.dy + 1.0;
      totalEnergy += interaction.combinedMass / distSq;
    }
  }
  return totalEnergy;
}

export function multiply(a: number, b: number): number {
  return a * b;
}
