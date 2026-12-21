/**
 * The parameters of a plan as the form on the page has them, and what they are to the planner
 * and on the command line. Lengths here are in R, the radius of the model's bounding sphere, so
 * that they mean the same for every model.
 */
import { fitDistance } from '../core/camera.ts';
import type { Denominator } from '../core/plan.ts';
import { FRAME_MARGIN, FULL_AZIMUTH, FULL_ELEVATION } from '../core/space.ts';
import type { Format } from '../io/common.ts';
import { t } from '../text/index.ts';
import { type Document, FORMAT } from './document.ts';
import { DEFAULTS, type PlanRequest, PRESET_ELEVATION, type Preset, toNumber } from './request.ts';
import { signed } from './text.ts';

type Range = [number, number];

export interface Params {
  preset: Preset;
  goal: 'views' | 'coverage';
  views: number;
  /** Make up that many where fewer cover as much; see `Goal`. */
  exact: boolean;
  /** In percent. */
  coverage: number;
  /** What the coverage asked for is a share of, and the most cameras to reach it with. */
  of: Denominator;
  maxViews: number;
  /** Whether `maxIncidence` is asked for, or being in the picture is enough. */
  limitIncidence: boolean;
  maxIncidence: number;
  transparent: PlanRequest['transparent'];
  elevation: Range;
  /** `null`: the distance that just holds the whole model. */
  distance: Range | null;
  frameAll: boolean;
  /** Without limits on where cameras stand: in gaps and hollows of the model too. */
  cavities: boolean;
  fov: number;
  azimuth: Range;
  upAxis: 'y' | 'z';
  resolution: Range;
  /** Pixels per R; 0 for no limit. */
  minDensity: number;
  sides: PlanRequest['sides'];
  candidates: number;
  samples: number;
  checkSamples: number;
  seed: number;
}

/**
 * Around an object: from a little under level to steeply above, as one photographs a thing on a
 * stand. (`--preset orbit` alone leaves the elevation open.)
 */
const AROUND: Range = [-10, 70];

export const PRESETS: { id: string; preset: Preset; views: number }[] = [
  { id: 'orbit-12', preset: 'orbit', views: 12 },
  { id: 'orbit-24', preset: 'orbit', views: 24 },
  { id: 'turntable-12', preset: 'turntable', views: 12 },
  { id: 'turntable-24', preset: 'turntable', views: 24 },
  { id: 'free-12', preset: 'free', views: 12 },
  { id: 'free-24', preset: 'free', views: 24 },
];

/** What choosing a preset sets: the number of cameras and where they may stand. */
export function presetParams(preset: Preset, views: number) {
  return {
    preset,
    goal: 'views' as const,
    views,
    elevation: preset === 'orbit' ? AROUND : PRESET_ELEVATION[preset],
    distance: null,
    frameAll: true,
    azimuth: FULL_AZIMUTH,
  };
}

/** The preset the parameters are, or `null` when they have been changed from one. */
export function presetOf(params: Params): string | null {
  const same = PRESETS.find(({ preset, views }) => {
    const own: Partial<Params> = presetParams(preset, views);
    return Object.entries(own).every(
      ([key, value]) => JSON.stringify(params[key as keyof Params]) === JSON.stringify(value),
    );
  });
  return same?.id ?? null;
}

export const INITIAL: Params = {
  ...presetParams('orbit', DEFAULTS.views),
  exact: true,
  coverage: 95,
  of: 'exterior',
  maxViews: DEFAULTS.maxViews,
  limitIncidence: true,
  maxIncidence: 70,
  transparent: 'opaque',
  cavities: false,
  fov: DEFAULTS.fov,
  upAxis: 'y',
  resolution: DEFAULTS.resolution,
  minDensity: 0,
  sides: 'front',
  candidates: DEFAULTS.candidates,
  samples: DEFAULTS.samples,
  checkSamples: DEFAULTS.checkSamples,
  seed: DEFAULTS.seed,
};

/** Which way is up in most files of a format; only glTF says. */
export function usualUp(format: Format): Params['upAxis'] {
  return format === 'stl' || format === 'ply' ? 'z' : 'y';
}

/** What the form keeps folded away: how the surface is judged, the pictures, the sampling. */
export const ADVANCED = [
  'exact',
  'of',
  'maxViews',
  'limitIncidence',
  'transparent',
  'fov',
  'frameAll',
  'cavities',
  'sides',
  'resolution',
  'minDensity',
  'candidates',
  'samples',
  'checkSamples',
  'seed',
] as const satisfies (keyof Params)[];

/** What only one of the goals takes. */
export const OF_GOAL = {
  views: ['views', 'exact'],
  coverage: ['coverage', 'of', 'maxViews'],
} as const satisfies Record<Params['goal'], (keyof Params)[]>;

/** Those of `ADVANCED` that are not as the page starts, and are in use. */
export function changedAdvanced(params: Params): Field[] {
  const idle: readonly Field[] = OF_GOAL[params.goal === 'views' ? 'coverage' : 'views'];
  return ADVANCED.filter(
    (key) => !idle.includes(key) && JSON.stringify(params[key]) !== JSON.stringify(INITIAL[key]),
  );
}

/** The distance that just holds the whole model, in R. */
export function framingDistance(fov: number, resolution: Range): number {
  const lens = { fovY: fov, aspect: resolution[0] / resolution[1], ortho: false };
  return fitDistance(1, lens, FRAME_MARGIN);
}

/** @param radius of the model's bounding sphere, in model units */
export function toRequest(p: Params, radius: number): PlanRequest {
  return {
    command: 'plan',
    goal:
      p.goal === 'views'
        ? { kind: 'views', views: p.views, exact: p.exact }
        : { kind: 'coverage', coverage: p.coverage / 100, of: p.of, maxViews: p.maxViews },
    minViews: 1,
    constraints: {
      upAxis: p.upAxis,
      lens: { fovY: p.fov, aspect: p.resolution[0] / p.resolution[1], ortho: false },
      azimuth: p.azimuth,
      elevation: p.elevation,
      distance: p.distance && [p.distance[0] * radius, p.distance[1] * radius],
      frameAll: p.frameAll,
      free: p.preset === 'free',
      cavities: p.preset === 'free' && p.cavities,
    },
    preset: p.preset,
    aim: undefined,
    sides: p.sides,
    transparent: p.transparent,
    maxIncidence: p.limitIncidence ? p.maxIncidence : 90,
    minDensity: p.minDensity / radius,
    resolution: p.resolution,
    candidates: p.candidates,
    samples: p.samples,
    checkSamples: p.checkSamples,
    seed: p.seed,
  };
}

/** The options of plan on the command line that ask for the same; defaults are left out. */
export function toArguments(p: Params, radius: number): string[] {
  const out: string[] = [];
  const add = (name: string, value: string | number, usual?: string | number) => {
    if (value !== usual) out.push(`--${name}`, String(value));
  };
  const request = toRequest(p, radius);
  if (p.goal === 'views') {
    add('views', p.views);
    if (p.exact) out.push('--exact');
  } else {
    add('coverage', p.coverage);
    add('of', p.of, 'exterior');
    add('max-views', p.maxViews, DEFAULTS.maxViews);
  }
  add('preset', p.preset, 'orbit');
  if (p.preset !== 'free') {
    add('elevation', p.elevation.join(':'), PRESET_ELEVATION[p.preset].join(':'));
    add('azimuth', p.azimuth.join(':'), FULL_AZIMUTH.join(':'));
    if (request.constraints.distance) add('distance', request.constraints.distance.join(':'));
    if (!p.frameAll) out.push('--no-frame-all');
  } else if (p.cavities) out.push('--allow-cavities');
  add('up', p.upAxis, 'y');
  add('fov', p.fov, DEFAULTS.fov);
  add('resolution', p.resolution.join('x'), DEFAULTS.resolution.join('x'));
  add('max-incidence', request.maxIncidence, 90);
  add('min-density', request.minDensity, 0);
  add('sides', p.sides, 'front');
  add('transparent', p.transparent, 'opaque');
  add('candidates', p.candidates, DEFAULTS.candidates);
  add('samples', p.samples, DEFAULTS.samples);
  add('check-samples', p.checkSamples, DEFAULTS.checkSamples);
  add('seed', p.seed, DEFAULTS.seed);
  return out;
}

/** Where the cameras of a plan may stand. */
export type Place = Pick<
  Params,
  'preset' | 'elevation' | 'azimuth' | 'distance' | 'frameAll' | 'cavities'
>;

/** The place that is anywhere outside the model. */
export const ANYWHERE: Place = {
  preset: 'free',
  elevation: FULL_ELEVATION,
  azimuth: FULL_AZIMUTH,
  distance: null,
  frameAll: true,
  cavities: false,
};

/** The place a plan was made with, from the file it is in; `null` for any other file. */
export function placeOf(file: unknown): Place | null {
  const { format, model, settings } = (file ?? {}) as Partial<Document>;
  if (format !== FORMAT || !settings || !model) return null;
  const { preset, azimuth, elevation, distances, frame_all, fov_y, resolution } = settings;
  if (preset !== 'orbit' && preset !== 'turntable' && preset !== 'free') return null;
  if (preset === 'free') return { ...ANYWHERE, cavities: settings.allow_cavities === true };
  const numbers = (value: unknown): number[] =>
    Array.isArray(value) && value.every(Number.isFinite) ? value : [];
  const stood = numbers(distances);
  if (stood.length === 0) return null;
  // To ten digits: in R and back a length would gain a tail of them.
  const inR = (length: number) => Number((length / model.radius).toPrecision(10));
  const near = inR(stood[0]);
  const far = inR(stood[stood.length - 1]);
  const fit = framingDistance(Number(fov_y), numbers(resolution) as Range);
  const place: Place = {
    preset,
    elevation: numbers(elevation) as Range,
    azimuth: numbers(azimuth) as Range,
    distance: near === far && Math.abs(near - fit) < 1e-6 ? null : [near, far],
    frameAll: frame_all !== false,
    cavities: false,
  };
  const { errors } = readTyped(typed({ ...INITIAL, ...place, fov: Number(fov_y) }), INITIAL);
  return Object.keys(errors).length === 0 ? place : null;
}

export interface Saved {
  document: Document;
  params: Params;
  /** What it was asked for, of which `unknown` has no parameter in the form. */
  request: PlanRequest;
  unknown: string[];
}

/** A plan from the file it is in; `null` for any other file, or one that does not add up. */
export function savedPlan(file: unknown): Saved | null {
  const place = placeOf(file);
  const document = file as Document;
  if (!place || !isWhole(document)) return null;
  const { settings: s, model, conventions, cameras } = document;
  const { views, exact, coverage, of, max_views } = s.goal as Record<string, unknown>;
  const incidence = Number(s.max_incidence);
  const round = (value: number) => Number(value.toPrecision(12));
  const asked = {
    ...INITIAL,
    ...place,
    goal: coverage === undefined ? 'views' : 'coverage',
    views: views ?? Math.max(1, cameras.length),
    exact: exact ?? INITIAL.exact,
    coverage: coverage === undefined ? INITIAL.coverage : round(Number(coverage) * 100),
    of: of ?? INITIAL.of,
    maxViews: max_views ?? INITIAL.maxViews,
    limitIncidence: incidence < 90,
    maxIncidence: incidence < 90 ? incidence : INITIAL.maxIncidence,
    transparent: s.transparent,
    fov: s.fov_y,
    upAxis: conventions.up_axis,
    resolution: s.resolution,
    minDensity: round(Number(s.min_density) * model.radius),
    sides: s.sides,
    // Files of before it was written have only how many there were in the end.
    candidates: s.candidates_asked_for ?? INITIAL.candidates,
    samples: s.samples,
    checkSamples: s.check_samples,
    seed: s.seed,
  } as Params;
  const { params, errors } = readTyped(typed(asked), INITIAL);
  if (Object.keys(errors).length > 0) return null;
  const aim = s.aim as [number, number, number];
  const off = Math.max(...aim.map((v, k) => Math.abs(v - model.center[k])));
  const request = toRequest(params, model.radius);
  const unknown: string[] = [];
  if (off > 1e-9 * model.radius) {
    request.aim = aim;
    unknown.push('--aim');
  }
  if (s.projection === 'orthographic') {
    request.constraints.lens.ortho = true;
    unknown.push('--ortho');
  }
  if (Number(s.min_views) > 1) {
    request.minViews = Number(s.min_views);
    unknown.push('--min-views');
  }
  return { document, params, request, unknown };
}

/** Whether all of a plan that is read here or shown is there. */
function isWhole({ settings, model, conventions, cameras, result, curve }: Document): boolean {
  const parts = [settings.goal, model.inspection, conventions, result?.coverage?.exterior, curve];
  const places = [settings.aim, model.center, cameras];
  return (
    parts.every((part) => typeof part === 'object' && part !== null) && places.every(Array.isArray)
  );
}

/** The limits on where the cameras may stand, each of which can be left out. */
export const LIMITS = ['elevation', 'azimuth', 'distance'] as const;
export type Limit = (typeof LIMITS)[number];

/** What is typed in the form: text as it stands, right or wrong. */
export type Typed = {
  [K in Exclude<keyof Params, 'preset'>]: Params[K] extends number
    ? string
    : Params[K] extends Range | null
      ? [string, string]
      : Params[K];
} & {
  /** Off: the free preset, whatever the limits say; they stay for when it is on again. */
  limited: boolean;
  /** The preset that the limits are those of. */
  around: Exclude<Preset, 'free'>;
  limits: Record<Limit, boolean>;
};

export type Field = keyof Params;

const isFull = (range: Range, full: Range) => range[0] <= full[0] && range[1] >= full[1];

export function typed(p: Params): Typed {
  const pair = (range: Range | null): [string, string] =>
    range ? [signed(String(range[0])), signed(String(range[1]))] : ['', ''];
  const { preset, ...rest } = p;
  const limited = preset !== 'free';
  const around = limited ? preset : 'orbit';
  // Without limits, those of the preset the page starts with stand ready.
  const { elevation, azimuth, distance } = limited ? p : presetParams(around, 1);
  return {
    ...rest,
    limited,
    around,
    limits: {
      elevation: !isFull(elevation, FULL_ELEVATION),
      azimuth: !isFull(azimuth, FULL_AZIMUTH),
      distance: distance !== null,
    },
    views: String(p.views),
    coverage: String(p.coverage),
    maxViews: String(p.maxViews),
    maxIncidence: String(p.maxIncidence),
    elevation: pair(elevation),
    distance: pair(distance),
    fov: String(p.fov),
    azimuth: pair(azimuth),
    resolution: pair(p.resolution),
    minDensity: String(p.minDensity),
    candidates: String(p.candidates),
    samples: String(p.samples),
    checkSamples: String(p.checkSamples),
    seed: String(p.seed),
  };
}

/** Units and full-width signs typed along with a number say nothing more than the field does. */
function numberIn(text: string): number {
  // Full-width digits and signs, as Chinese input methods give them, become the plain ones.
  return toNumber(
    text
      .normalize('NFKC')
      .replace(/[\s°%R,]/g, '')
      .replace(/−/g, '-'),
  );
}

/**
 * The parameters typed, or what is wrong with them, by field. A field that is not in use is not
 * checked: it keeps its last good value.
 */
export function readTyped(
  typed: Typed,
  last: Params,
): { params: Params; errors: Partial<Record<Field, string>> } {
  const errors: Partial<Record<Field, string>> = {};
  const params: Params = { ...last, ...pickChoices(typed) };

  const number = (field: NumberField, min: number, max: number, whole: boolean, used = true) => {
    const value = numberIn(typed[field]);
    if (value >= min && value <= max && (!whole || Number.isInteger(value))) params[field] = value;
    else if (used) errors[field] = t.typed[whole ? 'whole' : 'number'](group(min), group(max));
  };
  const pair = (field: RangeField): Range | null => {
    const values = typed[field].map(numberIn);
    return values.every(Number.isFinite) ? (values as Range) : null;
  };

  number('views', 1, 1000, true, typed.goal === 'views');
  number('coverage', 1.01, 100, false, typed.goal === 'coverage');
  if (errors.coverage) errors.coverage = t.typed.coverage;
  number('maxViews', 1, 1000, true, typed.goal === 'coverage');
  number('maxIncidence', 1, 90, false, typed.limitIncidence);
  number('fov', 1, 179, false);
  number('minDensity', 0, 1e9, false);
  if (errors.minDensity) errors.minDensity = t.typed.density;
  number('candidates', 1, 100_000, true);
  number('samples', 100, 10_000_000, true);
  number('checkSamples', 100, 10_000_000, true);
  number('seed', 0, 2 ** 32 - 1, true);

  const size = pair('resolution');
  if (size?.every((v) => Number.isInteger(v) && v >= 1 && v <= 65536)) params.resolution = size;
  else errors.resolution = t.typed.resolution;

  /** One that is not in use leaves everything open. */
  const limit = <K extends Limit>(
    key: K,
    open: Params[K],
    wrong: (range: Range) => string | false,
  ) => {
    if (!typed.limited || !typed.limits[key]) {
      params[key] = open;
      return;
    }
    const range = pair(key);
    const { bounds, azimuthBounds } = t.typed;
    const message = range ? wrong(range) : key === 'azimuth' ? azimuthBounds : bounds;
    if (message) errors[key] = message;
    else params[key] = range as Params[K];
  };
  limit('elevation', FULL_ELEVATION, ([low, high]) => {
    if (low < -90 || high > 90) return t.typed.elevation;
    return low > high && t.typed.order;
  });
  limit('azimuth', FULL_AZIMUTH, ([from, to]) => {
    if (from >= to)
      return to + 360 > from && to + 360 - from <= 360
        ? t.typed.azimuthAcross(signed(String(from)), signed(String(to + 360)))
        : t.typed.azimuthOrder;
    return to - from > 360 && t.typed.azimuthRange;
  });
  limit('distance', null, ([near, far]) => {
    const fit = framingDistance(params.fov, params.resolution);
    if (!(near > 0)) return t.typed.positive;
    if (near > far) return t.typed.order;
    if (typed.frameAll && far < fit) return t.typed.tooNear(roundUp(fit));
    return far <= 1 && t.typed.inside;
  });
  if (!typed.limited) params.frameAll = true;
  else params.cavities = false;

  // Too much memory for what each candidate camera sees of each sample: refused before it is asked for.
  const cameras = params.candidates * (params.preset === 'free' ? 2.25 : 1.25);
  if (!errors.candidates && !errors.samples && (cameras * params.samples) / 8 > 2 ** 31)
    errors.candidates = t.problems.tooMuch;
  return { params, errors };
}

type NumberField = { [K in Field]: Params[K] extends number ? K : never }[Field];
type RangeField = 'elevation' | 'azimuth' | 'distance' | 'resolution';

function pickChoices(t: Typed) {
  const { goal, exact, of, limitIncidence, transparent, frameAll, cavities, upAxis, sides } = t;
  const preset: Preset = t.limited ? t.around : 'free';
  const choices = {
    goal,
    exact,
    of,
    limitIncidence,
    transparent,
    frameAll,
    cavities,
    upAxis,
    sides,
  };
  return { preset, ...choices };
}

/** Rounded up in the second decimal, so that what it says is enough. */
export function roundUp(value: number): string {
  return (Math.ceil(value * 100) / 100).toFixed(2);
}

function group(value: number): string {
  return value.toLocaleString('en-US').replace('-', '−');
}
