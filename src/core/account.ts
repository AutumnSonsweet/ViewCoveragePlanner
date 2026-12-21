/**
 * The last step of a run: why the rest of the surface is in no picture, and what layouts used
 * without planning would cover.
 */
import { baselines } from './baselines.ts';
import {
  type Bits,
  clearFrom,
  getBit,
  makeBits,
  noneOf,
  orInto,
  popcount,
  setBit,
} from './bits.ts';
import type { Counted } from './count.ts';
import { MISS_REASONS, type PlanDetail, type PlanDraft, type PlanResult } from './plan.ts';
import type { RayVisibility } from './providers.ts';
import type { Samples } from './sampling.ts';
import type { Scene } from './scene.ts';
import { rowOf, type SeenRule } from './visibility.ts';
import { reachAt, voxelsOf } from './voxel.ts';

export async function account(
  scene: Scene,
  { draft, seen, within }: Counted,
  rays: RayVisibility,
): Promise<PlanResult> {
  const { samples, rule, exterior, covered } = draft.detail;
  // Of the exterior, each set below holds the one before it, so what is in one and not in the
  // last is what a reason accounts for.
  const { byCameras, reachable } = await within();
  const without = (set: Bits, less: Bits) => {
    const rest = set.slice();
    clearFrom(rest, less);
    return rest;
  };
  const missed: PlanDetail['missed'] = {
    ...whyHidden(scene, samples, rule, noneOf(samples.n, exterior, seen)),
    constraints: without(exterior, reachable),
    budget: without(byCameras, covered),
    'not-searched': without(reachable, byCameras),
  };
  return {
    ...draft,
    counts: { ...draft.counts, reachable: popcount(reachable) },
    missed: Object.fromEntries(
      MISS_REASONS.map((reason) => [reason, popcount(missed[reason])]),
    ) as PlanResult['missed'],
    baselines: await compareLayouts(draft, rays),
    detail: { ...draft.detail, missed },
  };
}

/** Why each of the samples in `hidden`, which no line from outside the model meets, is so. */
function whyHidden(scene: Scene, samples: Samples, rule: SeenRule, hidden: Bits) {
  const { n, pos, nrm, tri } = samples;
  const found = { sealed: makeBits(n), 'no-sight': makeBits(n), unresolved: makeBits(n) };
  const names = { sealed: 'sealed', outside: 'no-sight', unresolved: 'unresolved' } as const;
  for (let i = 0; i < n; i++) {
    if (!getBit(hidden, i)) continue;
    const p = pos.subarray(3 * i, 3 * i + 3);
    const normal = nrm.subarray(3 * i, 3 * i + 3);
    const toward = (direction: ArrayLike<number>) =>
      reachAt(voxelsOf(scene), scene.bvh, p, direction, rule.offset, tri[i]);
    let reach = toward(normal);
    if (rule.sides === 'either' && reach !== 'outside') {
      const behind = toward(normal.map((v) => -v));
      if (behind !== 'sealed') reach = behind;
    }
    setBit(found[names[reach]], i);
  }
  return found;
}

/**
 * What layouts used without planning cover with as many cameras. Anything they alone see lies
 * outside the denominators and is left out: it would take a sample that a few cameras see and
 * thousands of tries all miss.
 */
async function compareLayouts(
  { space, views, detail }: PlanDraft,
  rays: RayVisibility,
): Promise<PlanResult['baselines']> {
  const { samples, rule, exterior } = detail;
  const out: PlanResult['baselines'] = [];
  for (const baseline of views.length > 0 ? baselines(space, views.length) : []) {
    const seen = await rays.matrix(samples, baseline.cameras, rule);
    const union = makeBits(samples.n);
    for (let c = 0; c < seen.nCams; c++) orInto(union, rowOf(seen, c));
    clearFrom(union, noneOf(samples.n, exterior));
    out.push({
      id: baseline.id,
      views: baseline.cameras.length,
      covered: popcount(union),
      elevation: baseline.elevation,
    });
  }
  return out;
}
