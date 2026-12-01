export function add(a: number, b: number): number {
  return a + b;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function mul(a: number, b: number): number {
  return a * b;
}
