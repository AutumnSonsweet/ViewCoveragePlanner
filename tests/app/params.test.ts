/** The form: what is typed, what is asked of the planner, and the same on the command line. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  changedAdvanced,
  INITIAL,
  LIMITS,
  type Params,
  PRESETS,
  presetOf,
  presetParams,
  readTyped,
  savedPlan,
  type Typed,
  toArguments,
  toRequest,
  typed,
  usualUp,
} from '../../src/app/params.ts';
import { parseCommandLine } from '../../src/cli/args.ts';

const RADIUS = 0.2871;
const none = { elevation: false, azimuth: false, distance: false };

/** What the command line makes of the options, without what is only its own. */
function fromCommandLine(params: Params): Record<string, unknown> {
  const parsed = parseCommandLine(
    ['plan', 'model.glb', ...toArguments(params, RADIUS)],
    () => ({}),
  );
  if (parsed === 'help') throw new Error('not a request');
  const request = toRequest(params, RADIUS);
  return Object.fromEntries(
    Object.keys(request).map((key) => [key, parsed[key as keyof typeof parsed]]),
  );
}

describe('the options of the command line ask for the same', () => {
  const cases: [string, Partial<Params>][] = [
    ['as the page starts', {}],
    ...PRESETS.map(({ id, preset, views }): [string, Partial<Params>] => [
      id,
      presetParams(preset, views),
    ]),
    ['a target coverage', { goal: 'coverage', coverage: 97.5 }],
    ['no incidence limit', { limitIncidence: false }],
    [
      'everything changed',
      {
        maxIncidence: 62.5,
        transparent: 'ignore',
        fov: 33.3,
        elevation: [-12.5, 41],
        distance: [1.7, 4.25],
        frameAll: false,
        azimuth: [-170, 95.5],
        upAxis: 'z',
        resolution: [1920, 1080],
        minDensity: 350,
        sides: 'both',
        candidates: 777,
        samples: 12_345,
        checkSamples: 54_321,
        seed: 9,
      },
    ],
  ];
  it.each(cases)('%s', (_, change) => {
    const params = { ...INITIAL, ...change };
    expect(fromCommandLine(params)).toEqual(toRequest(params, RADIUS));
  });
});

describe('the form', () => {
  const read = (change: Partial<Typed>, from: Params = INITIAL) =>
    readTyped({ ...typed(from), ...change }, from);

  it.each(PRESETS)('shows $id and reads it back', ({ id, preset, views }) => {
    const params = { ...INITIAL, ...presetParams(preset, views) };
    expect(read({}, params)).toEqual({ params, errors: {} });
    expect(presetOf(params)).toBe(id);
    expect(presetOf({ ...params, views: views + 1 })).toBeNull();
  });

  it('takes numbers as they are written in Chinese text', () => {
    expect(read({ views: ' ２４ ' }).params.views).toBe(24);
    expect(read({ elevation: ['−30', '+60'] }).params.elevation).toEqual([-30, 60]);
  });

  /** With every limit on where the cameras may stand taken. */
  const limited = (change: Partial<Typed>): Partial<Typed> => ({
    limits: { elevation: true, azimuth: true, distance: true },
    distance: ['4', '5'],
    ...change,
  });
  const wrong: [string, Partial<Typed>, string, string][] = [
    ['no cameras', { views: '0' }, 'views', '应为 1 到 1,000 之间的整数'],
    ['half a camera', { views: '2.5' }, 'views', '应为 1 到 1,000 之间的整数'],
    ['nothing', { views: '' }, 'views', '应为 1 到 1,000 之间的整数'],
    ['words', { fov: 'abc' }, 'fov', '应为 1 到 179 之间的数'],
    [
      'over a hundred per cent',
      { goal: 'coverage', coverage: '101' },
      'coverage',
      '应大于 1，不超过 100',
    ],
    ['beyond grazing', { maxIncidence: '91' }, 'maxIncidence', '应为 1 到 90 之间的数'],
    ['limits the wrong way round', { elevation: ['50', '10'] }, 'elevation', '下限大于上限'],
    ['past the pole', { elevation: ['-95', '10'] }, 'elevation', '应在 −90 到 90 之间'],
    ['one end only', { elevation: ['', '10'] }, 'elevation', '应填写下限和上限'],
    ['more than a turn', limited({ azimuth: ['-180', '190'] }), 'azimuth', '范围不应超过 360 度'],
    ['one distance', limited({ distance: ['3', ''] }), 'distance', '应填写下限和上限'],
    [
      'too close for the whole model',
      limited({ distance: ['1.5', '2'] }),
      'distance',
      '上限小于 3.07 R，画面放不下整个模型。要拍近景，在“高级”中取消“每张图都包含整个模型”',
    ],
    [
      'inside the model',
      limited({ distance: ['0.5', '1'], frameAll: false }),
      'distance',
      '上限应大于 1 R，相机不能进入包围球',
    ],
    [
      'more than fits in memory',
      { candidates: '100000', samples: '10000000' },
      'candidates',
      '候选相机数 × 采样点数过大，内存不足',
    ],
  ];
  it.each(wrong)('%s', (_, change, field, message) => {
    const { params, errors } = read(change);
    expect(errors).toEqual({ [field]: message });
    // What was wrong is not taken; what was there stays.
    if (field !== 'candidates')
      expect(params[field as keyof Params]).toEqual(INITIAL[field as keyof Params]);
  });

  it('says what to type instead', () => {
    const over = limited({ azimuth: ['170', '−170'] });
    expect(read(over).errors.azimuth).toBe('起点应小于终点；跨过 180° 时填 170 ~ 190');
    const behind = read(limited({ azimuth: ['170', '190'] }));
    expect(behind.errors).toEqual({});
    expect(fromCommandLine(behind.params)).toEqual(toRequest(behind.params, RADIUS));
    expect(read(limited({ distance: ['1.2', '2'] })).errors.distance).toContain(
      '取消“每张图都包含整个模型”',
    );
  });

  it('minds only the goal and the limits in use', () => {
    expect(read({ goal: 'coverage', views: 'x' }).errors).toEqual({});
    expect(read({ limitIncidence: false, maxIncidence: 'x' }).errors).toEqual({});
    expect(read({ limited: false, elevation: ['x', ''] }).errors).toEqual({});
    expect(read({ elevation: ['x', ''], limits: none }).errors).toEqual({});
  });

  it('without limits on where cameras stand asks for the free preset, and has them back after', () => {
    const before = { ...INITIAL, elevation: [-20, 45] as [number, number], frameAll: false };
    const free = read({ limited: false }, before).params;
    expect(free).toEqual({ ...INITIAL, ...presetParams('free', 12) });
    expect(presetOf(free)).toBe('free-12');
    expect(toArguments(free, RADIUS)).toEqual(
      expect.arrayContaining(['--views', '12', '--exact', '--preset', 'free']),
    );
    // Cavities are for those without limits only.
    expect(read({ cavities: true }, before).params).toEqual(before);
    const within = read({ limited: false, cavities: true }, before).params;
    expect(within).toEqual({ ...free, cavities: true });
    expect(toArguments(within, RADIUS)).toContain('--allow-cavities');
    expect(fromCommandLine(within)).toEqual(toRequest(within, RADIUS));
    const text = { ...typed(before), limited: false };
    expect(readTyped({ ...text, limited: true }, free)).toEqual({ params: before, errors: {} });
    // Chosen from the start, it has those of the first preset to come back to.
    expect(readTyped({ ...typed(free), limited: true }, free).params).toEqual(INITIAL);
  });

  it('leaves open what is not ticked', () => {
    const full = { elevation: [-90, 90], azimuth: [-180, 180], distance: null };
    expect(read({ limits: none }).params).toEqual({ ...INITIAL, ...full });
    const all = limited({ elevation: ['0', '30'], azimuth: ['-45', '45'] });
    for (const only of LIMITS) {
      const { params, errors } = read({ ...all, limits: { ...none, [only]: true } });
      expect(errors).toEqual({});
      const asked = { elevation: [0, 30], azimuth: [-45, 45], distance: [4, 5] }[only];
      expect(params).toEqual({ ...INITIAL, ...full, [only]: asked });
      expect(fromCommandLine(params)).toEqual(toRequest(params, RADIUS));
      // Read back from what was made of it, the same are ticked.
      expect(typed(params).limits).toEqual({ ...none, [only]: true });
    }
  });

  it('takes the axis that is up from the format', () => {
    expect((['glb', 'gltf', 'obj', 'stl', 'ply'] as const).map(usualUp).join('')).toBe('yyyzz');
  });

  it('counts what is changed of the parameters that are folded away', () => {
    expect(changedAdvanced(INITIAL)).toEqual([]);
    expect(changedAdvanced({ ...INITIAL, ...presetParams('turntable', 24) })).toEqual([]);
    expect(read({ maxIncidence: '60', views: '9' }).params).not.toEqual(INITIAL);
    expect(changedAdvanced(read({ maxIncidence: '60', views: '9' }).params)).toEqual([]);
    expect(changedAdvanced({ ...INITIAL, seed: 3, resolution: [1920, 1080] })).toEqual([
      'resolution',
      'seed',
    ]);
    // Of the two goals, what belongs to the one not asked for is out of sight.
    const other = { exact: false, of: 'all', maxViews: 80 } as const;
    expect(changedAdvanced({ ...INITIAL, ...other })).toEqual(['exact']);
    const target = { ...INITIAL, ...other, goal: 'coverage' } as const;
    expect(changedAdvanced(target)).toEqual(['of', 'maxViews']);
    expect(fromCommandLine(target)).toEqual(toRequest(target, RADIUS));
  });

  it('opens a plan with settings in its file that are no more, such as a colouring', () => {
    const { document } = JSON.parse(readFileSync('public/sample/plan.json', 'utf8'));
    const settings = { ...document.settings, scheme: 'sand-blue' };
    const old = savedPlan({ ...document, settings, scheme: 'sand-blue' });
    expect(old?.unknown).toEqual([]);
    expect(old?.params).toEqual(INITIAL);
    expect(old?.request).toEqual(savedPlan(document)?.request);
  });
});
