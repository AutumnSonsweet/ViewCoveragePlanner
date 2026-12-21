/** Sines and arcs of our own: right, and the same everywhere (the end-to-end tests see to that). */
import { describe, expect, it } from 'vitest';
import * as trig from '../../src/core/trig.ts';

const near = (value: number, right: number) =>
  expect(Math.abs(value - right)).toBeLessThanOrEqual(
    2 ** -51 * Math.max(Math.abs(right), 2 ** -1000),
  );

describe('trig', () => {
  it('gives what the engine gives, but for the last bits', () => {
    for (let i = -4000; i <= 4000; i++) {
      const x = (i * 1.0007) / (i % 2 ? 3 : 700);
      near(trig.sin(x), Math.sin(x));
      near(trig.cos(x), Math.cos(x));
      near(trig.tan(x), Math.tan(x));
      near(trig.asin(i / 4000), Math.asin(i / 4000));
      near(trig.atan2(x, 1.5 - x), Math.atan2(x, 1.5 - x));
    }
  });

  it('is exact where exactness is expected', () => {
    expect([trig.sin(0), trig.cos(0), trig.cos(Math.PI)]).toEqual([0, 1, -1]);
    expect([trig.asin(1), trig.asin(-1)]).toEqual([Math.PI / 2, -Math.PI / 2]);
    expect([trig.atan2(0, 0), trig.atan2(0, -1), trig.atan2(1, 0)]).toEqual([
      0,
      Math.PI,
      Math.PI / 2,
    ]);
    expect(trig.norm(2, 3, 6)).toBe(7);
  });

  it('takes angles of any size', () => {
    near(trig.sin(700_000.25), Math.sin(700_000.25));
    expect(Math.abs(trig.sin(1e9) - Math.sin(1e9))).toBeLessThan(1e-6);
  });
});
