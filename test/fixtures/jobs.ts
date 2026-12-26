import { double } from "./helper.ts";

export function add(a: number, b: number): number {
  return a + b;
}

export function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

export const quadruple = (n: number): number => double(double(n));

export function answer(): number {
  return 42;
}

export function noResult(n: number): void {
  fib(n);
}

export function failAbove(n: number, limit: number): number {
  if (n > limit) throw new Error("too big: " + n);
  return n;
}

export function allocate(count: number): number {
  let total = 0;
  for (let i = 0; i < count; i++) {
    const text = "item" + i;
    total += text.length;
  }
  return total;
}

let calls = 0;
export function countCalls(): number {
  calls++;
  return calls;
}

export function sum16(
  a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number,
  i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number,
): number {
  return a + b + c + d + e + f + g + h + i + j + k + l + m + n + o + 100 * p;
}
