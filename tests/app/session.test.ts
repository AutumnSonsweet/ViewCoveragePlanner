/** What the page is told about a plan: the same as the command line writes, and what it adds. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Document } from '../../src/app/document.ts';
import { faultOf, faultText } from '../../src/app/fault.ts';
import { findingsOf } from '../../src/app/findings.ts';
import {
  ANYWHERE,
  INITIAL,
  type Params,
  placeOf,
  type Saved,
  savedPlan,
  toArguments,
  toRequest,
} from '../../src/app/params.ts';
import { type Outcome, Session } from '../../src/app/session.ts';
import { meshRemarks } from '../../src/app/text.ts';
import { run } from '../../src/cli/run.ts';
import { mergeMeshes, turned } from '../../src/core/mesh.ts';
import { parseCameras } from '../../src/export/json.ts';
import { rayPool } from '../../src/node/ray-pool.ts';
import { toGlb, toGlbWithMaterials, toObj } from '../helpers/files.ts';
import { box, holeCylinder, icosphere, nestedBoxes } from '../helpers/shapes.ts';

const SMALL = { candidates: 200, samples: 4000, checkSamples: 8000 };
const params = (change: Partial<Params> = {}): Params => ({ ...INITIAL, ...SMALL, ...change });
const open = (bytes: Uint8Array, name = 'model.glb') =>
  new Session(bytes, name, () => null, rayPool, true);
const never = () => new AbortController().signal;

let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'vcp-session-'));
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const glass = { extensions: { KHR_materials_transmission: { transmissionFactor: 1 } } };
const showcase = toGlbWithMaterials(
  mergeMeshes([box(2, [0, 0, 0], 2), box(1)]),
  [48, 12],
  [glass, {}],
);
const hole = toGlb(holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 64, 8));

/** The shares of all causes come to what is not covered. */
function expectComplete(outcome: Outcome): void {
  const { result } = outcome.document;
  const missed = Object.values(outcome.causes).reduce((sum, places) => sum + places.count, 0);
  expect(missed / result.check_samples).toBeCloseTo(1 - result.coverage.all.coverage, 9);
}

describe('the result on the page is the result of the command line', () => {
  const cases: [string, Uint8Array, Partial<Params>][] = [
    ['as the page starts', hole, {}],
    [
      'a target, from a turntable',
      hole,
      { goal: 'coverage', coverage: 80, preset: 'turntable', elevation: [0, 60] },
    ],
    [
      'near, with more than one limit',
      hole,
      { distance: [1.6, 2.2], frameAll: false, minDensity: 400, views: 6 },
    ],
    ['free', hole, { preset: 'free', elevation: [-90, 90], views: 8 }],
    ['free, and into cavities', hole, { ...ANYWHERE, cavities: true, views: 8 }],
    [
      'a share of all the surface',
      hole,
      { goal: 'coverage', coverage: 70, of: 'all', maxViews: 9 },
    ],
    ['without the glass', showcase, { transparent: 'ignore', views: 6 }],
  ];
  it.each(cases)('%s', async (_, bytes, change) => {
    const asked = params(change);
    const file = join(folder, 'model.glb');
    const output = join(folder, 'cli.json');
    writeFileSync(file, bytes);
    const session = open(bytes);
    try {
      const outcome = await session.plan(
        { request: toRequest(asked, session.info.radius), drawn: 'opaque' },
        never(),
      );
      const { radius } = session.info;
      const status = await run(
        [
          'plan',
          file,
          ...toArguments(asked, radius),
          '-o',
          output,
          '--report',
          join(folder, 'r.md'),
        ],
        { stdout: () => {}, stderr: () => {}, cwd: folder, language: 'zh' as const },
      );
      expect(status).toBe(0);
      const written = JSON.parse(readFileSync(output, 'utf8')) as Document;
      expect(JSON.parse(JSON.stringify(outcome.document))).toEqual(written);
      expectComplete(outcome);
      // Opened again, the file puts the limits it was planned with into the form.
      const { preset, elevation, azimuth, distance, frameAll, cavities } = asked;
      const place = { preset, elevation, azimuth, distance, frameAll, cavities };
      expect(placeOf(written)).toEqual(place);

      // And all the rest of them; its cameras are found to cover what it says, so it stands.
      const saved = savedPlan(written);
      // Of the two goals, only the one asked for is in the file.
      const { exact, coverage, of, maxViews } = params();
      const goal =
        asked.goal === 'views'
          ? { coverage, of, maxViews }
          : { exact, views: written.cameras.length };
      expect({ ...saved?.params, ...goal }).toEqual({ ...asked, ...goal });
      expect(saved?.unknown).toEqual([]);
      const again = await session.plan(
        {
          request: {
            ...(saved as Saved).request,
            command: 'evaluate',
            goal: { kind: 'evaluate', compare: false },
          },
          given: parseCameras(written, outcome.views[0]),
          drawn: asked.transparent,
          saved: written,
        },
        never(),
      );
      expect(again.document).toBe(written);
      const places = ({ views }: Outcome) =>
        views.map(({ position, target }) => [position, target]);
      expect(places(again)).toEqual(places(outcome));
    } finally {
      session.close();
    }
  });

  it('says what of a plan has no place in the form', () => {
    const file = join(folder, 'model.glb');
    writeFileSync(file, toGlb(icosphere(3)));
    const output = join(folder, 'aimed.json');
    const io = { stdout: () => {}, stderr: () => {}, cwd: folder, language: 'zh' as const };
    const args = ['--views', '3', '--samples', '2000', '--check-samples', '2000', '-q'];
    const more = ['--aim', '0,0.1,0', '--min-views', '2', '--ortho'];
    return run(['plan', file, ...args, ...more, '-o', output], io).then((status) => {
      expect(status).toBe(0);
      const saved = savedPlan(JSON.parse(readFileSync(output, 'utf8')));
      expect(saved?.unknown).toEqual(['--aim', '--ortho', '--min-views']);
      // One that lacks a part is no plan.
      for (const part of ['settings', 'model', 'conventions', 'cameras', 'result', 'curve'])
        expect(savedPlan({ ...saved?.document, [part]: undefined })).toBeNull();
      const { aim: _, ...settings } = saved?.document.settings ?? {};
      expect(savedPlan({ ...saved?.document, settings })).toBeNull();
      expect(saved?.request).toMatchObject({ minViews: 2, constraints: { lens: { ortho: true } } });
    });
  });

  it('only a plan says where its cameras might stand', () => {
    const plan = { format: 'view-coverage-planner/1', model: { radius: 1 } };
    const settings = { preset: 'orbit', azimuth: [-180, 180], elevation: [0, 60], fov_y: 40 };
    const good = { ...settings, distances: [4, 5], resolution: [1024, 1024], frame_all: true };
    expect(placeOf({ ...plan, settings: good })?.distance).toEqual([4, 5]);
    for (const other of [
      null,
      [],
      {},
      plan,
      { ...plan, settings },
      { ...plan, settings: { ...good, distances: ['4'] } },
      { ...plan, settings: { ...good, elevation: [60, 0] } },
      { ...plan, settings: { ...good, preset: 'other' } },
      { settings: good, model: plan.model },
    ])
      expect(placeOf(other)).toBeNull();
  });
});

describe('what the page adds', () => {
  it('a level for every triangle drawn, and the model without its glass', async () => {
    const session = open(showcase);
    const whole = session.display.triangles;
    const opaque = await session.plan(
      { request: toRequest(params(), session.info.radius), drawn: 'opaque' },
      never(),
    );
    expect(opaque.display).toBeNull();
    expect(opaque.counted.seen.length).toBe(whole);
    const request = toRequest(params({ transparent: 'ignore' }), session.info.radius);
    const bare = await session.plan({ request, drawn: 'opaque' }, never());
    expect(bare.display?.triangles).toBe(bare.counted.seen.length);
    const again = await session.plan({ request, drawn: 'ignore' }, never());
    expect(again.display).toBeNull();
    expect(again.counted.seen).toEqual(bare.counted.seen);
    session.close();
  });

  it('each cause with one thing to do, the largest first', async () => {
    const session = open(hole);
    const asked = params({ views: 4, maxIncidence: 40 });
    const outcome = await session.plan(
      { request: toRequest(asked, session.info.radius), drawn: 'opaque' },
      never(),
    );
    const { outer } = findingsOf(outcome, asked);
    expect(outer.map(({ cause }) => cause)).toEqual(
      expect.arrayContaining(['incidence', 'elevation', 'budget']),
    );
    expect(outer.map(({ share }) => share)).toEqual(
      outer.map(({ share }) => share).toSorted((a, b) => b - a),
    );
    const of = (cause: string) => outer.find((finding) => finding.cause === cause);
    expect(of('incidence')?.remedy).toEqual({
      kind: 'change',
      label: '改为 50° 重新规划',
      change: { maxIncidence: 50 },
    });
    expect(of('elevation')?.text).toMatch(/^俯仰角下限 −10°，无法从下方拍到。放宽到 −\d0°，/);
    const budget = of('budget')?.remedy;
    expect(budget?.kind === 'change' && budget.change.views).toBeGreaterThan(4);
    session.close();
  });

  it('says of a target not reached whether more cameras would help', async () => {
    const facets = open(toGlb(icosphere(4)));
    const at = async (change: Partial<Params>, maxViews: number) => {
      const asked = params({ goal: 'coverage', ...ANYWHERE, ...change });
      const request = toRequest(asked, facets.info.radius);
      const { coverage } = asked;
      const goal = {
        kind: 'coverage',
        coverage: coverage / 100,
        of: 'exterior',
        maxViews,
      } as const;
      const outcome = await facets.plan(
        { request: { ...request, goal }, drawn: 'opaque' },
        never(),
      );
      const { outer } = findingsOf(outcome, { ...asked, maxViews });
      return { outcome, budget: outer.find(({ cause }) => cause === 'budget') };
    };
    // Stopped at the most cameras allowed: more of them would do.
    const stopped = await at({ maxIncidence: 30, coverage: 99 }, 6);
    expect(stopped.outcome.document.result.ran_out_at).toBeNull();
    expect(stopped.budget?.text).toBe('已达到相机数上限 6 台，增加相机还能提高覆盖率。');
    expect(stopped.budget?.remedy).toEqual({
      kind: 'change',
      label: '上限改为 12 台，重新规划',
      change: { maxViews: 12 },
    });
    // No candidate adds anything before that.
    const spent = await at({ maxIncidence: 30, coverage: 100, candidates: 8 }, 64);
    const { ran_out_at, views } = spent.outcome.document.result;
    expect(views).toBeLessThan(64);
    expect(ran_out_at).toBe(views);
    facets.close();
  });

  it('would rather let the cameras down than look at a grazing angle', async () => {
    const session = open(toGlb(box([10, 0.01, 10], [0, 0, 0], 8)));
    const asked = params({ exact: false });
    const at = (wanted: Params) =>
      session.plan({ request: toRequest(wanted, session.info.radius), drawn: 'opaque' }, never());
    const outcome = await at(asked);
    const [first] = findingsOf(outcome, asked).outer;
    // The underside: within 70° of its normal from 20° below level on.
    expect(first.cause).toBe('elevation');
    expect(first.share).toBeGreaterThan(0.4);
    expect(first.text).toMatch(
      /^俯仰角下限 −10°，无法从下方拍到。放宽到 −[234]0°，可多覆盖约 [45]\d\.\d%。$/,
    );
    const { remedy } = first;
    if (remedy.kind !== 'change') throw new Error('nothing to do');
    expect(remedy.label).toMatch(/^放宽到 −[234]0°，重新规划$/);
    const wider = await at({ ...asked, ...remedy.change });
    expect(wider.document.result.coverage.exterior.coverage).toBeGreaterThan(0.99);
    session.close();
  });

  it('tells what only lifting all limits on position brings from what that does not', async () => {
    const session = open(hole);
    // The floor of the hole is in sight only from near its axis, which both limits keep out.
    const asked = params({ elevation: [30, 60], azimuth: [90, 100], maxIncidence: 60 });
    const outcome = await session.plan(
      { request: toRequest(asked, session.info.radius), drawn: 'opaque' },
      never(),
    );
    const { outer } = findingsOf(outcome, asked);
    const position = outer.find(({ cause }) => cause === 'position');
    expect(position?.text).toBe('取消位置限制后才能拍到。');
    expect(position?.remedy).toEqual({
      kind: 'change',
      label: '取消位置限制，重新规划',
      change: ANYWHERE,
    });
    const several = outer.find(({ cause }) => cause === 'several');
    expect(several?.remedy).toMatchObject({ change: { preset: 'free', limitIncidence: false } });
    // With them lifted, the surface that was put down to them is within reach.
    const lifted = { ...asked, ...ANYWHERE };
    const free = await session.plan(
      { request: toRequest(lifted, session.info.radius), drawn: 'opaque' },
      never(),
    );
    const most = ({ document: { result } }: Outcome) =>
      result.coverage.reachable.area / result.coverage.exterior.area;
    expect(most(free)).toBeGreaterThanOrEqual(most(outcome) + (position?.share ?? 1) - 0.002);
    expect(findingsOf(free, lifted).outer.map(({ cause }) => cause)).not.toContain('position');
    session.close();
  });

  it('what lies inside is listed apart', async () => {
    const session = open(toObj(nestedBoxes(4)), 'boxes.obj');
    const asked = params();
    const outcome = await session.plan(
      { request: toRequest(asked, session.info.radius), drawn: 'opaque' },
      never(),
    );
    const { inner } = findingsOf(outcome, asked);
    expect(inner.map(({ cause, remedy }) => [cause, remedy.kind])).toEqual([['sealed', 'locate']]);
    expectComplete(outcome);
    session.close();
  });
});

describe('working ahead', () => {
  it('changes nothing in the plan, finished, given up or for another question', async () => {
    const plain = open(hole);
    const request = toRequest(params(), plain.info.radius);
    const expected = await plain.plan({ request, drawn: 'opaque' }, never());
    plain.close();
    const others = toRequest(params({ maxIncidence: 50 }), plain.info.radius);
    for (const [ahead, stopAt] of [
      [request, null],
      [request, 'visibility'],
      [others, null],
    ] as const) {
      const session = open(hole);
      const stop = new AbortController();
      const work = session.warmUp(ahead, stop.signal, (step) => {
        if (step === stopAt) stop.abort();
      });
      if (stopAt) await expect(work).rejects.toThrow();
      else await work;
      expect(await session.plan({ request, drawn: 'opaque' }, never())).toEqual(expected);
      session.close();
    }
  });
});

describe('giving up', () => {
  it('stops at the next pause, and the session plans again as if nothing had been', async () => {
    const session = open(hole);
    const request = toRequest(params(), session.info.radius);
    const first = await session.plan({ request, drawn: 'opaque' }, never());
    for (const at of ['visibility', 'accounting', 'colouring']) {
      const stop = new AbortController();
      const given = session.plan({ request, drawn: 'opaque' }, stop.signal, (step) => {
        if (step === at) stop.abort();
      });
      await expect(given).rejects.toThrow();
    }
    const last = await session.plan({ request, drawn: 'opaque' }, never());
    expect(last).toEqual(first);
    session.close();
  });
});

describe('models that cannot be used, each in one line', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const flat = 'v 0 0 0\nv 1 1 1\nv 2 2 2\nf 1 2 3\n';
  const cases: [string, string, Uint8Array, RegExp][] = [
    ['an empty file', 'a.obj', new Uint8Array(0), /空/],
    ['a picture', 'a.glb', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]), /./],
    ['no area', 'a.obj', bytes(flat), /^所有面的面积都是零，没有可拍的表面$/],
    ['half a file', 'a.glb', toGlb(icosphere(2)).slice(0, 200), /./],
  ];
  it.each(cases)('%s', (_, name, data, message) => {
    let said = '';
    try {
      open(data, name).prepare('opaque');
    } catch (error) {
      said = faultText(faultOf(error));
    }
    expect(said).toMatch(message);
    expect(said).not.toMatch(/\n|计算出错/);
  });
});

it('turns a model over that shows its back', async () => {
  const bytes = toGlb(turned(icosphere(3)));
  const asked = params({ views: 4 });
  const planned = async (flip: boolean) => {
    const session = new Session(bytes, 'model.glb', () => null, rayPool, true, { flip });
    const { info } = session;
    const request = toRequest(asked, info.radius);
    const outcome = await session.plan({ request, drawn: 'opaque' }, never());
    session.close();
    return { info, outcome };
  };
  const inwards = await planned(false);
  expect(inwards.info.inspection.inward_normals).toBe(true);
  expect(inwards.outcome.document.result.views).toBe(0);
  const righted = await planned(true);
  expect(righted.info).toMatchObject({ flipped_normals: true });
  expect(meshRemarks(righted.info).map(({ text }) => text)).toEqual(['法线已翻转']);
  expect(righted.outcome.document.result.coverage.exterior.coverage).toBeGreaterThan(0.6);

  const file = join(folder, 'inwards.glb');
  writeFileSync(file, bytes);
  const args = [...toArguments(asked, inwards.info.radius), '--flip-normals'];
  const out = join(folder, 'turned.json');
  const io = { stdout: () => {}, stderr: () => {}, cwd: folder, language: 'zh' as const };
  expect(await run(['plan', file, ...args, '-q', '-o', out], io)).toBe(0);
  const written = JSON.parse(readFileSync(out, 'utf8')) as Document;
  expect(written.cameras).toEqual(JSON.parse(JSON.stringify(righted.outcome.document.cameras)));
});

it('says what the check of the mesh found', () => {
  expect(meshRemarks(open(toGlb(box(1))).info)).toEqual([]);
  const other = open(toObj(box(1)).slice(0, -8), 'cut.stl').info;
  expect(meshRemarks(other).map(({ text }) => text)).toContain(
    '扩展名为 .stl，内容为 OBJ，已按内容读取',
  );
});

it('the plan that comes with the page is the one its model gets now', async () => {
  const at = (name: string) => new URL(`../../public/sample/${name}`, import.meta.url);
  const session = open(readFileSync(at('marble_bust.glb')), 'marble_bust.glb');
  const outcome = await session.plan(
    { request: toRequest(INITIAL, session.info.radius), drawn: 'opaque' },
    never(),
  );
  const stored = JSON.parse(readFileSync(at('plan.json'), 'utf8'));
  expect(JSON.parse(JSON.stringify(outcome.document))).toEqual(stored.document);
  expect(outcome.uniform).toEqual(stored.uniform);
  expect(stored.triangles).toBe(session.display.triangles);
  const light = await session.openness('opaque', never());
  const arrays = readFileSync(at('plan.bin'));
  const { seen, tone } = outcome.counted;
  const colours = arrays.subarray(arrays.length - 3 * stored.triangles);
  expect(Buffer.compare(colours, Buffer.concat([seen, tone, light]))).toBe(0);
  session.close();
});
