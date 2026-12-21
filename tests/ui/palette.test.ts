/** Missed places stand out from seen ones, also for those who tell fewer colours apart. */
import { expect, it } from 'vitest';
import { COLOURS } from '../../src/ui/colours.ts';
import { distance, lightOf, oklab, seenWith, type Triple, VISIONS } from '../helpers/colour.ts';

const lit = (c: Triple, share: number) => c.map((v) => v * share) as Triple;

/** The least difference between what is missed and what is seen, however either is lit. */
function least(missed: string, seen: readonly string[], vision: number[]): number {
  let min = Infinity;
  for (const colour of seen)
    for (let a = 0.35; a <= 1.05; a += 0.1)
      for (let b = 0.35; b <= 1.05; b += 0.1) {
        const own = oklab(seenWith(vision, lit(lightOf(missed), 0.55 + 0.45 * a)));
        min = Math.min(min, distance(own, oklab(seenWith(vision, lit(lightOf(colour), b)))));
      }
  return 100 * min;
}

it.each(Object.keys(VISIONS))('missed and seen apart: %s', (vision) => {
  const { missed, seen } = COLOURS;
  expect(least(missed, seen, VISIONS[vision])).toBeGreaterThan(8);
});

it('gets darker with each camera', () => {
  const light = COLOURS.seen.map((colour) => oklab(lightOf(colour))[0]);
  for (let i = 1; i < light.length; i++) expect(light[i - 1] - light[i]).toBeGreaterThan(0.05);
});
