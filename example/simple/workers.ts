/**
 * Simple worker functions compiled by scriptc for native thread execution.
 */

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

export function multiply(a: number, b: number): number {
  return a * b;
}
