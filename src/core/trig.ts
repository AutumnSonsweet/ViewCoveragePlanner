/**
 * Sines, arcs and lengths that come out the same to the last bit in every engine. The language
 * leaves the last bits of `Math.sin` and its like to each engine, and even builds of one engine
 * differ; the choice of a camera can turn on one. Sums, products and square roots are exact by
 * the standard, so what is built from them alone is the same everywhere.
 *
 * Ported from fdlibm, https://www.netlib.org/fdlibm/, for the angles that occur here: the kernels
 * of k_sin.c and k_cos.c (its last step as in FreeBSD's msun), the reduction of e_rem_pio2.c and
 * the arc tangent of s_atan.c. Their notice:
 *
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 */

export function sin(x: number): number {
  const [quarter, r, tail] = toQuarter(x);
  const value = quarter & 1 ? kernelCos(r, tail) : kernelSin(r, tail);
  return quarter & 2 ? -value : value;
}

export function cos(x: number): number {
  const [quarter, r, tail] = toQuarter(x);
  const value = quarter & 1 ? kernelSin(r, tail) : kernelCos(r, tail);
  return (quarter + 1) & 2 ? -value : value;
}

export function tan(x: number): number {
  return sin(x) / cos(x);
}

export function asin(x: number): number {
  return atan2(x, Math.sqrt((1 - x) * (1 + x)));
}

export function atan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  // The ratio at most one, so that nothing overflows; the rest by symmetry.
  const steep = Math.abs(y) > Math.abs(x);
  const ratio = atan(steep ? Math.abs(x / y) : Math.abs(y / x));
  const first = steep ? HALF_PI - (ratio - HALF_PI_TAIL) : ratio;
  const half = x < 0 ? Math.PI - (first - 2 * HALF_PI_TAIL) : first;
  return y < 0 ? -half : half;
}

/** The length of a vector; its parts are far from the ends of what a number can hold. */
export function norm(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

const HALF_PI = 1.5707963267948966;
const HALF_PI_TAIL = 6.123233995736766e-17;
/** π/2 in three parts of 33 bits, each with what is left after it. */
const PARTS = [
  [1.5707963267341256, 6.077100506506192e-11],
  [6.077100506303966e-11, 2.0222662487959506e-21],
  [2.0222662487111665e-21, 8.4784276603689e-32],
];

/** An angle as a number of quarter turns and the rest, within an eighth, in two parts. */
function toQuarter(angle: number): [number, number, number] {
  // The parts are exact up to 2^19 quarter turns; beyond, whole turns come off first.
  const x = Math.abs(angle) < 8e5 ? angle : angle % (2 * Math.PI);
  if (Math.abs(x) <= Math.PI / 4) return [0, x, 0];
  const quarters = Math.round(x / HALF_PI);
  let rest = x;
  let tail = 0;
  for (const [part, left] of PARTS) {
    const before = rest;
    const taken = quarters * part;
    rest = before - taken;
    tail = quarters * left - (before - rest - taken);
    const r = rest - tail;
    // Enough bits are left, unless the angle is very near a multiple of π/2.
    if (Math.abs(r) > Math.abs(x) * 2 ** -16) return [quarters, r, rest - r - tail];
  }
  const r = rest - tail;
  return [quarters, r, rest - r - tail];
}

function kernelSin(x: number, tail: number): number {
  const z = x * x;
  const v = z * x;
  const r =
    0.00833333333332249 +
    z *
      (-0.0001984126982985795 +
        z * (0.0000027557313707070068 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10)));
  return x - (z * (0.5 * tail - v * r) - tail - v * -0.16666666666666632);
}

function kernelCos(x: number, tail: number): number {
  const z = x * x;
  const r =
    z *
    (0.0416666666666666 +
      z *
        (-0.001388888888887411 +
          z *
            (0.00002480158728947673 +
              z *
                (-2.7557314351390663e-7 +
                  z * (2.087572321298175e-9 + z * -1.1359647557788195e-11)))));
  const half = 0.5 * z;
  const w = 1 - half;
  return w + (1 - w - half + (z * r - x * tail));
}

/** Where the arc tangent is expanded from, and its value there in two parts. */
const ANCHORS: { over: number; from: (x: number) => number; high: number; low: number }[] = [
  {
    over: 0.6875,
    from: (x) => (x - 1) / (x + 1),
    high: 0.7853981633974483,
    low: 3.061616997868383e-17,
  },
  {
    over: 0.4375,
    from: (x) => (2 * x - 1) / (2 + x),
    high: 0.4636476090008061,
    low: 2.2698777452961687e-17,
  },
];
const ATAN = [
  0.3333333333333293, -0.19999999999876483, 0.14285714272503466, -0.11111110405462356,
  0.09090887133436507, -0.0769187620504483, 0.06661073137387531, -0.058335701337905735,
  0.049768779946159324, -0.036531572744216916, 0.016285820115365782,
];

/** For 0 to 1. */
function atan(x: number): number {
  const anchor = ANCHORS.find(({ over }) => x >= over);
  const t = anchor ? anchor.from(x) : x;
  const z = t * t;
  let sum = 0;
  for (let i = ATAN.length - 1; i >= 0; i--) sum = ATAN[i] + z * sum;
  const correction = t * z * sum;
  return anchor ? anchor.high - (correction - anchor.low - t) : t - correction;
}
