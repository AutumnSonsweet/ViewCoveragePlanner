/**
 * The 95 % Wilson interval for a share seen in `k` of `n` samples. It stays inside [0, 1] and
 * holds near 0 and 1, where the plain normal interval does not. Stratified samples scatter less
 * than the independent ones it assumes, so for them it is on the wide side.
 */
export function wilsonInterval(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.959964;
  const p = k / n;
  const denominator = 1 + (z * z) / n;
  const middle = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (middle - half) / denominator), Math.min(1, (middle + half) / denominator)];
}
