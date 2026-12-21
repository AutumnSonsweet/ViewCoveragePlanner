/** Bit sets over sample indices: one bit per sample, 32 to a word. */

export type Bits = Uint32Array;

export function wordsFor(n: number): number {
  return (n + 31) >>> 5;
}

export function makeBits(n: number): Bits {
  return new Uint32Array(wordsFor(n));
}

/** All of the first `n` bits set. */
export function fullBits(n: number): Bits {
  const bits = makeBits(n).fill(0xffffffff);
  if (n & 31) bits[bits.length - 1] = (1 << (n & 31)) - 1;
  return bits;
}

export function getBit(bits: Bits, i: number): boolean {
  return ((bits[i >>> 5] >>> (i & 31)) & 1) === 1;
}

export function setBit(bits: Bits, i: number): void {
  bits[i >>> 5] |= 1 << (i & 31);
}

export function popcount32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function popcount(bits: Bits): number {
  let count = 0;
  for (let w = 0; w < bits.length; w++) if (bits[w] !== 0) count += popcount32(bits[w]);
  return count;
}

/** `into |= from`. */
export function orInto(into: Bits, from: Bits): void {
  for (let w = 0; w < into.length; w++) into[w] |= from[w];
}

/** `into &= ~from`. */
export function clearFrom(into: Bits, from: Bits): void {
  for (let w = 0; w < into.length; w++) into[w] &= ~from[w];
}

/** What is in both sets, as a new set. */
export function both(a: Bits, b: Bits): Bits {
  return a.map((word, w) => word & b[w]);
}

/** The union of the sets given, as a new set of `n` bits. */
export function unionOf(n: number, ...sets: Bits[]): Bits {
  const out = makeBits(n);
  for (const set of sets) orInto(out, set);
  return out;
}

/** The first `n` bits that are in none of the sets given. */
export function noneOf(n: number, ...sets: Bits[]): Bits {
  const out = fullBits(n);
  for (const set of sets) clearFrom(out, set);
  return out;
}
