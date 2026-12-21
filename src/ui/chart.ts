/** Coverage against the number of cameras: the plan, and as many spread evenly. */
import type { Document } from '../app/document.ts';
import type { Uniform } from '../app/session.ts';
import { percent } from '../app/text.ts';
import { t } from '../text/index.ts';
import { svg } from './dom.ts';

const HEIGHT = 150;
/** Room for the numbers on the left, the names on the right, and the numbers below. */
const LEFT = 32;
const RIGHT = 96;
const TOP = 18;
const BOTTOM = 24;

interface Point {
  views: number;
  coverage: number;
}

/** @param even the share that each number of cameras spread evenly covers */
export function drawChart(box: HTMLElement, document: Document, even: Uniform): void {
  const { result, cameras, settings } = document;
  const { views } = result;
  // Added up here: the curve of the document starts at the cameras that were there already.
  let total = 0;
  const plan = cameras.map((camera): Point => {
    total += camera.new_coverage;
    return { views: camera.index, coverage: total };
  });
  const ends = [
    {
      name: settings.command === 'evaluate' ? t.result.existing : t.result.thisPlan,
      dot: 'd1',
      share: result.coverage.exterior.coverage,
    },
    { name: t.result.uniform, dot: 'd2', share: even.at(-1)?.coverage ?? 0 },
  ];
  const width = Math.max(box.clientWidth, 200);
  const right = width - RIGHT;
  const { from, step } = scaleFrom(Math.min(...[...plan, ...even].map((p) => p.coverage)));
  const x = (n: number) => LEFT + (views > 1 ? ((n - 1) / (views - 1)) * (right - LEFT) : 0);
  const y = (share: number) =>
    HEIGHT - BOTTOM - ((share - from) / (1 - from)) * (HEIGHT - BOTTOM - TOP);

  const chart = svg('svg', {
    class: 'chart',
    viewBox: `0 0 ${width} ${HEIGHT}`,
    height: HEIGHT,
    role: 'img',
    'aria-label': t.result.chart(
      views,
      ends.map((end) => `${end.name} ${percent(end.share)}`),
    ),
  });
  for (let share = from; share <= 1.0001; share += step) {
    const at = y(share);
    chart.append(
      svg('line', { class: 'gr', x1: LEFT, x2: right, y1: at, y2: at }),
      svg(
        'text',
        { x: LEFT - 5, y: at + 3.5, 'text-anchor': 'end' },
        `${Math.round(share * 100)}%`,
      ),
    );
  }
  for (const n of ticks(views))
    chart.append(svg('text', { x: x(n), y: HEIGHT - 8, 'text-anchor': 'middle' }, String(n)));

  const path = (points: Point[]) =>
    points
      .map((p, i) => `${i ? 'L' : 'M'}${x(p.views).toFixed(1)} ${y(p.coverage).toFixed(1)}`)
      .join('');
  chart.append(
    svg('path', { class: 'l2', d: path(even) }),
    svg('path', { class: 'l1', d: path(plan) }),
  );

  // The names keep clear of each other, the higher line's above.
  const [a, b] = ends.map((end) => y(end.share));
  const apart = Math.max(0, 15 - Math.abs(a - b)) / 2;
  const shifts = a <= b ? [-apart, apart] : [apart, -apart];
  for (const i of [1, 0]) {
    const { name, dot, share } = ends[i];
    chart.append(
      svg('circle', { class: dot, cx: x(views), cy: y(share), r: 4 }),
      svg(
        'text',
        { class: 'lb', x: right + 9, y: y(share) + 4 + shifts[i] },
        `${name} ${percent(share)}`,
      ),
    );
  }

  addReadout(chart, { plan, even, x, right });
  box.replaceChildren(chart);
}

/** The numbers under the pointer, over the chart. */
function addReadout(
  chart: SVGElement,
  {
    plan,
    even,
    x,
    right,
  }: { plan: Point[]; even: Point[]; x: (n: number) => number; right: number },
): void {
  const line = svg('line', { class: 'at', y1: TOP, y2: HEIGHT - BOTTOM });
  const words = svg('text', { class: 'lb', x: 0, y: 9 });
  const show = (shown: boolean) => {
    for (const each of [line, words]) each.setAttribute('visibility', shown ? 'visible' : 'hidden');
  };
  show(false);
  const hit = svg('rect', {
    class: 'hit',
    x: LEFT - 8,
    y: 0,
    width: right - LEFT + 16,
    height: HEIGHT,
  });
  const read = (event: Event) => {
    const at = (event as PointerEvent).clientX - chart.getBoundingClientRect().left;
    const [nearest] = plan.toSorted(
      (p, q) => Math.abs(x(p.views) - at) - Math.abs(x(q.views) - at),
    );
    if (!nearest) return;
    const other = even.find((p) => p.views === nearest.views);
    for (const end of ['x1', 'x2']) line.setAttribute(end, String(x(nearest.views)));
    words.textContent = t.result.readout(
      nearest.views,
      percent(nearest.coverage),
      other ? percent(other.coverage) : null,
    );
    show(true);
  };
  hit.addEventListener('pointermove', read);
  hit.addEventListener('pointerdown', read);
  hit.addEventListener('pointerleave', () => show(false));
  chart.append(line, words, hit);
}

/** Where the scale starts, and its step: from a round number below the lowest value to 100 %. */
function scaleFrom(low: number): { from: number; step: number } {
  for (const step of [0.02, 0.05, 0.1])
    if (low >= 1 - 4 * step) return { from: 1 - 4 * step, step };
  return low >= 0.4
    ? { from: 0.4, step: 0.2 }
    : low >= 0.2
      ? { from: 0.2, step: 0.2 }
      : { from: 0, step: 0.25 };
}

/** The first and last number of cameras, and round ones between. */
function ticks(views: number): number[] {
  if (views <= 1) return [1];
  const step = [1, 2, 4, 5, 8, 10, 16, 20, 50, 100, 200].find((s) => views / s <= 4) ?? 250;
  const between = [];
  for (let n = step; n < views - step / 2; n += step) if (n > 1) between.push(n);
  return [1, ...between, views];
}
