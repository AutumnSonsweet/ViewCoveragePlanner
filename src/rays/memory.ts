/**
 * Rays that remember their answers: planning again for the same model asks much of what it asked
 * before, as whether a place can be seen from outside at all. A question is the same when it is
 * about the same samples, cameras and rule; of a set of samples only those not asked about yet
 * are put to the rays.
 */
import { type Bits, clearFrom, makeBits, orInto } from '../core/bits.ts';
import type { RayVisibility } from '../core/providers.ts';
import type { Samples } from '../core/sampling.ts';
import type { VisMatrix } from '../core/visibility.ts';
import type { RayPool } from './pool.ts';

/** The most all answers may take, in bytes; those longest unused go first. */
const ROOM = 2 ** 27;

type Answer = { asked: Bits; found: Bits } | VisMatrix;

export function remembering(pool: RayPool): RayPool {
  const answers = new Map<string, Answer>();
  const numbers = new WeakMap<Samples, number>();
  let given = 0;
  let size = 0;

  const keyOf = (samples: Samples, ...question: unknown[]) => {
    let number = numbers.get(samples);
    if (number === undefined) {
      number = ++given;
      numbers.set(samples, number);
    }
    return `${number} ${JSON.stringify(question)}`;
  };
  const sizeOf = (key: string, answer: Answer) =>
    2 * key.length + 4 * ('bits' in answer ? answer.bits.length : 2 * answer.found.length);
  const drop = (key: string) => {
    const answer = answers.get(key);
    if (!answer) return;
    size -= sizeOf(key, answer);
    answers.delete(key);
  };
  const keep = (key: string, answer: Answer) => {
    drop(key);
    if (sizeOf(key, answer) > ROOM) return;
    answers.set(key, answer);
    size += sizeOf(key, answer);
    for (const oldest of answers.keys()) {
      if (size <= ROOM) break;
      drop(oldest);
    }
  };
  /** The samples of `mask` with a yes, asking only about those not asked about before. */
  const some = async (
    key: string,
    samples: Samples,
    mask: Bits,
    ask: (mask: Bits) => Promise<Bits>,
  ) => {
    const known = answers.get(key) as { asked: Bits; found: Bits } | undefined;
    const asked = known?.asked.slice() ?? makeBits(samples.n);
    const found = known?.found.slice() ?? makeBits(samples.n);
    const fresh = mask.slice();
    clearFrom(fresh, asked);
    if (fresh.some((word) => word !== 0)) {
      orInto(found, await ask(fresh));
      orInto(asked, fresh);
    }
    keep(key, { asked, found });
    return found.map((word, w) => word & mask[w]);
  };

  const wrap = (rays: RayVisibility): RayVisibility => ({
    exact: true,
    async matrix(samples, cameras, rule, progress) {
      const key = keyOf(samples, 'matrix', rule, cameras);
      const known = answers.get(key) as VisMatrix | undefined;
      const vis = known ?? (await rays.matrix(samples, cameras, rule, progress));
      if (known) progress?.(cameras.length, cameras.length);
      keep(key, vis);
      return vis;
    },
    seenByAny: (samples, cameras, rule, mask) =>
      some(keyOf(samples, 'any', rule, cameras), samples, mask, (fresh) =>
        rays.seenByAny(samples, cameras, rule, fresh),
      ),
    probe: (samples, target, rule, tries, mask, sought) =>
      some(keyOf(samples, sought, rule, tries, target), samples, mask, (fresh) =>
        rays.probe(samples, target, rule, tries, fresh, sought),
      ),
    close: () => rays.close(),
  });
  return { ...wrap(pool), until: (signal) => wrap(pool.until(signal)) };
}
