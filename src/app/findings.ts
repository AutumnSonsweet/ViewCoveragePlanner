/** What the result says is missing, why, and what to do about each. */
import { LIMITS } from '../core/limits.ts';
import { t } from '../text/index.ts';
import { ANYWHERE, type Params } from './params.ts';
import type { Cause, Places, Outcome as Whole } from './session.ts';
import { degrees, percent } from './text.ts';

type Outcome = Pick<Whole, 'document' | 'causes' | 'areaPerSample'>;

/**
 * What the button under a cause does: plan (or evaluate) again with a change, keep the cameras
 * evaluated and plan more, or turn the view to the place.
 */
export type Remedy =
  | { kind: 'change' | 'keep'; label: string; change: Partial<Params> }
  | { kind: 'locate'; label: string };

export interface Finding {
  cause: Cause;
  name: string;
  colour: string;
  /** Of the outer surface; of all the surface for what is not part of it. */
  share: number;
  text: string;
  remedy: Remedy;
}

const COLOURS: Record<Cause, string> = {
  incidence: '#d97706',
  elevation: '#7c3aed',
  azimuth: '#0e7490',
  distance: '#4d7c0f',
  density: '#be185d',
  position: '#57534e',
  several: '#a8a29e',
  'not-searched': '#1d4ed8',
  budget: '#c42b1c',
  sealed: '#6b7280',
  'no-sight': '#8b6f47',
  unresolved: '#475569',
};

/** The causes that are part of the outer surface; the rest no camera outside can see. */
const OUTER: Cause[] = [...LIMITS, 'several', 'not-searched', 'budget'];
const INNER: Cause[] = ['sealed', 'no-sight', 'unresolved'];
/** Less than this is not worth a line. */
const LEAST_SHARE = 0.0005;

/** Cameras offered beyond those evaluated, when the form does not ask for more than these. */
const MORE = 4;
/** And never more than this many; the form takes no more either. */
const MOST_VIEWS = 1000;

/** @param params what the result was planned with */
export function findingsOf(
  outcome: Outcome,
  params: Params,
): { outer: Finding[]; inner: Finding[] } {
  const { result } = outcome.document;
  const exterior = result.coverage.exterior.area / outcome.areaPerSample;
  const list = (causes: Cause[], whole: number) =>
    causes
      .flatMap((cause): Finding[] => {
        const places = outcome.causes[cause];
        const share = places ? places.count / whole : 0;
        if (!places || share < LEAST_SHARE) return [];
        return [
          {
            cause,
            name: t.causes[cause],
            colour: COLOURS[cause],
            share,
            ...explain(cause, places, outcome, params),
          },
        ];
      })
      .sort((a, b) => b.share - a.share);
  return { outer: list(OUTER, exterior), inner: list(INNER, result.check_samples) };
}

function explain(
  cause: Cause,
  places: Places,
  outcome: Outcome,
  params: Params,
): { text: string; remedy: Remedy } {
  const { result, settings } = outcome.document;
  const outer = result.coverage.exterior.area / outcome.areaPerSample;
  const evaluation = settings.command === 'evaluate';
  const words = t.findings;
  const again = evaluation ? words.reevaluate : words.replan;
  const locate: Remedy = { kind: 'locate', label: words.locate };
  const change = (label: string, change: Partial<Params>): Remedy => ({
    kind: 'change',
    label,
    change,
  });
  switch (cause) {
    case 'incidence': {
      const next = Math.min(90, params.maxIncidence + 10);
      return {
        text: words.incidence(degrees(params.maxIncidence)),
        remedy:
          next < 90
            ? change(words.setIncidence(degrees(next), again), { maxIncidence: next })
            : change(words.anyIncidence(again), { limitIncidence: false }),
      };
    }
    case 'elevation': {
      const [low, high] = params.elevation;
      const up = places.region.normal[params.upAxis === 'y' ? 1 : 2];
      let text = words.elevation(degrees(low), degrees(high));
      if (low > -90 && up < -0.5) text = words.fromBelow(degrees(low));
      else if (high < 90 && up > 0.5) text = words.fromAbove(degrees(high));
      const { wider } = places;
      if (!wider) return { text, remedy: locate };
      const more = percent((wider.share * places.count) / outer);
      const to = degrees(wider.elevation[wider.elevation[0] < low ? 0 : 1]);
      return {
        text: words.widening(text, to, more),
        remedy: change(words.widen(to, again), { elevation: wider.elevation }),
      };
    }
    case 'azimuth':
      return {
        text: words.azimuth(degrees(params.azimuth[0]), degrees(params.azimuth[1])),
        remedy: locate,
      };
    case 'distance': {
      const [from, to] = params.distance ?? [0, 0];
      return {
        text: words.distance(from, to),
        remedy: change(words.autoDistance(again), { distance: null, frameAll: true }),
      };
    }
    case 'density': {
      const [width, height] = params.resolution.map((v) => v * 2);
      return {
        text: words.density(params.minDensity),
        remedy:
          Math.max(width, height) <= 65536
            ? change(words.enlarge(width, height, again), { resolution: [width, height] })
            : locate,
      };
    }
    case 'position':
      return {
        text: words.position,
        remedy: change(words.anywhere(again), ANYWHERE),
      };
    case 'several':
      return {
        text: words.several,
        remedy: params.limitIncidence
          ? change(words.anyhow(again), { ...ANYWHERE, limitIncidence: false })
          : locate,
      };
    case 'not-searched': {
      const next = Math.min(100_000, params.candidates * 2);
      return {
        text: words.notSearched,
        remedy: change(words.moreCandidates(next, again), { candidates: next }),
      };
    }
    case 'budget': {
      if (!evaluation) return budget(outcome, params, locate);
      const { views } = result;
      const total = Math.min(MOST_VIEWS, params.views > views ? params.views : views + MORE);
      return {
        text: words.existing,
        remedy: {
          kind: 'keep',
          label: words.keep(total),
          change: { goal: 'views', views: total },
        },
      };
    }
    case 'sealed':
      return { text: words.sealed, remedy: locate };
    case 'no-sight':
      return params.preset === 'free' && params.cavities
        ? { text: words.cavityMissed, remedy: locate }
        : {
            text: words.cavity,
            remedy: change(words.enter(again), { ...ANYWHERE, cavities: true }),
          };
    case 'unresolved':
      return { text: words.unresolved, remedy: locate };
  }
}

/** How many more cameras are worth having: those that bring most of what more can bring. */
const MOST_OF_IT = 0.8;

function budget(
  { document }: Outcome,
  params: Params,
  locate: Remedy,
): { text: string; remedy: Remedy } {
  const words = t.findings;
  const { curve, result } = document;
  const now = result.coverage.exterior.coverage;
  const { goal, maxViews } = params;
  if (goal === 'coverage' && result.target?.reached === false && result.ran_out_at === null) {
    const next = Math.min(MOST_VIEWS, maxViews * 2);
    return {
      text: words.atMost(maxViews),
      remedy:
        next > maxViews
          ? {
              kind: 'change',
              label: words.raiseMost(next, words.replan),
              change: { maxViews: next },
            }
          : locate,
    };
  }
  const last = curve.at(-1);
  const enough = curve.find(
    (point) =>
      point.views > result.views &&
      point.coverage - now >= MOST_OF_IT * ((last?.coverage ?? 0) - now),
  );
  if (result.ran_out_at !== null || !enough || enough.coverage - now < 0.0001) {
    const samples = Math.min(10_000_000, params.samples * 2);
    return {
      text: result.ran_out_at === null ? words.crumbs : words.noSamples,
      remedy: {
        kind: 'change',
        label: words.moreSamples(samples, words.replan),
        change: { samples },
      },
    };
  }
  const more = words.moreCameras(enough.views - result.views, percent(enough.coverage - now));
  return {
    text: goal === 'coverage' && result.target?.reached ? words.reachedAnd(more) : more,
    remedy: {
      kind: 'change',
      label: words.setCameras(enough.views),
      change: { goal: 'views', views: enough.views },
    },
  };
}
