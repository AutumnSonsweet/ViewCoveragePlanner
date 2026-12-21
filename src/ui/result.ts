/** The result panel: the share covered, how it grows with the cameras, and what is missed and why. */
import type { Document } from '../app/document.ts';
import { type Finding, findingsOf } from '../app/findings.ts';
import { turnedInwards } from '../app/report.ts';
import type { Causes } from '../app/session.ts';
import { percent } from '../app/text.ts';
import { t } from '../text/index.ts';
import { flipNormals, locate, remedy, startPlan } from './actions.ts';
import { drawChart } from './chart.ts';
import { byId, h } from './dom.ts';
import { get, on, type Planned, type State } from './store.ts';

export function setUpResult(): void {
  const panel = byId('result');
  const drawCurves = ({ planned, rest: { uniform } }: Readonly<State>) => {
    const box = panel.querySelector<HTMLElement>('.chart-box');
    // Folded away it has no width; it is drawn when it gets one.
    if (box && box.clientWidth > 0 && planned && uniform)
      drawChart(box, planned.outcome.document, uniform);
  };
  on(['planned', 'language'], ({ planned }) => {
    panel.scrollTop = 0;
    panel.replaceChildren(...(planned ? content(planned) : unplanned()));
  });
  // What is known later takes the place kept for it.
  on(['planned', 'rest', 'language'], (state) => {
    drawCurves(state);
    const { planned, rest } = state;
    const fill = (place: string, ...with_: Node[]) =>
      panel.querySelector(place)?.replaceChildren(...with_);
    if (!planned || !rest.causes) return;
    fill('.causes', ...causesOf(planned, rest.causes));
    if (rest.document) fill('.reach', ...reachOf(rest.document));
  });
  on(['located', 'planned', 'rest', 'language'], ({ located }) => {
    for (const row of panel.querySelectorAll<HTMLElement>('.cause')) {
      const marked = row.dataset.cause === located;
      row.classList.toggle('on', marked);
      row.querySelector('.name')?.setAttribute('aria-pressed', String(marked));
    }
  });
  on(['busy', 'planned', 'rest', 'language'], ({ busy }) => {
    for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-plans]'))
      button.disabled = busy !== null;
  });
  let width = 0;
  new ResizeObserver(() => {
    const chart = panel.querySelector<HTMLElement>('.chart-box');
    if (!chart || chart.clientWidth === width) return;
    width = chart.clientWidth;
    drawCurves(get());
  }).observe(panel);
}

function unplanned(): Node[] {
  return [h('p', { class: 'hint' }, t.result.none)];
}

/** In the place of what is still being worked out. */
const pending = () => h('p', { class: 'hint' }, t.result.pending);

function content({ outcome, params }: Planned): Node[] {
  const { result } = outcome.document;
  if (result.views === 0) return [nothingFound(outcome.document), h('div', { class: 'causes' })];
  const { all, exterior } = result.coverage;
  const words = t.result;
  const error = (exterior.interval[1] - exterior.interval[0]) * 50;
  const lines = [words.checked(Math.max(error, 0.1).toFixed(1)), words.all(percent(all.coverage))];
  const { comparison, given_outside_constraints: outside } = result;
  if (comparison) lines.push(words.comparison(comparison.views, percent(comparison.coverage)));
  if (outside.length > 0) lines.push(words.outside(outside));
  if (result.target?.reached) lines.push(words.reached(params.coverage));
  else if (result.ran_out_at !== null)
    lines.push(
      words.ranOut(result.ran_out_at),
      ...(result.target ? [words.notReached(params.coverage)] : []),
      ...(result.views > result.ran_out_at ? [words.again(result.ran_out_at + 1)] : []),
    );
  else if (result.target) lines.push(words.notReachedWith(result.views, params.coverage));
  return [
    h('p', { class: 'big' }, percent(exterior.coverage)),
    h('p', { class: 'sub' }, words.exterior(result.views)),
    h('div', { class: 'reach' }, ...reachOf(outcome.document, false)),
    ...lines.map((line) => h('p', { class: 'hint' }, line)),
    h('h3', {}, words.curve),
    h('div', { class: 'chart-box' }, pending()),
    h('h3', {}, words.missed(missedText(exterior.coverage))),
    h('div', { class: 'causes' }, pending()),
  ];
}

/** How much could be covered, and what is in cavities, which is no part of the share on top. */
function reachOf({ result, settings, cameras }: Document, known = true): Node[] {
  const { exterior, reachable } = result.coverage;
  const later = (share: string) => (known ? share : t.result.pending);
  const lines = [t.result.most(later(percent(reachable.area / exterior.area)))];
  if (settings.allow_cavities === true) {
    const within = cameras.filter((camera) => camera.in_cavity).length;
    lines.push(t.result.cavities(later(percent(result.cavities.coverage)), within));
  }
  return lines.map((line) => h('p', { class: 'hint' }, line));
}

/** What is missed and why, under the heading that says how much. */
function causesOf({ outcome, params }: Planned, causes: Causes): Node[] {
  const { outer, inner } = findingsOf({ ...outcome, causes }, params);
  const { document } = outcome;
  const { all, exterior } = document.result.coverage;
  if (document.result.views === 0) {
    const found = [...outer, ...inner];
    // Seen from its wrong side, all of it would be put down to being inside.
    return found.length === 0 || turnedInwards(document)
      ? []
      : [h('h3', {}, t.result.why), ...list(found)];
  }
  const none = exterior.coverage < 1 ? t.result.scattered : t.result.whole;
  return [
    ...(outer.length > 0 ? list(outer) : [h('p', { class: 'hint' }, none)]),
    ...(inner.length > 0
      ? [h('h3', {}, t.result.inner(percent(1 - exterior.area / all.area))), ...list(inner)]
      : []),
  ];
}

/** What is left of the share as it is shown, so that the two add up. */
function missedText(covered: number): string {
  const shown = Number(percent(covered).replace('%', ''));
  return Number.isFinite(shown) ? `${(100 - shown).toFixed(1)}%` : percent(1 - covered);
}

function list(findings: Finding[]): HTMLElement[] {
  const bar = h('div', { class: 'mbar', 'aria-hidden': 'true' });
  for (const { share, colour } of findings) {
    const part = h('i');
    part.style.flexGrow = String(share * 1000);
    part.style.background = colour;
    bar.append(part);
  }
  return [bar, ...findings.map(causeRow)];
}

function causeRow({ cause, name, colour, share, text, remedy: what }: Finding): HTMLElement {
  const swatch = h('i');
  swatch.style.background = colour;
  const title = h(
    'button',
    { type: 'button', class: 'name', 'aria-pressed': 'false', title: t.result.show },
    swatch,
    name,
    h('em', {}, percent(share)),
  );
  const button = h(
    'button',
    { type: 'button', class: 'btn', 'data-plans': what.kind !== 'locate' },
    what.label,
  );
  const row = h('div', { class: 'cause', 'data-cause': cause }, title, h('p', {}, text), button);
  row.addEventListener('click', (event) => {
    if (event.target === button) remedy(cause, what);
    else locate(get().located === cause ? null : cause);
  });
  return row;
}

/** No camera within the limits sees anything. */
function nothingFound(document: Document): Node {
  const out: Node[] = [
    h('p', { class: 'sub' }, t.result.nowhere),
    h('p', { class: 'hint' }, t.result.nothingSeen),
  ];
  if (turnedInwards(document)) {
    const button = h('button', { type: 'button', class: 'btn', 'data-plans': true }, t.result.flip);
    button.addEventListener('click', () => void flipNormals().then(startPlan));
    out.push(h('p', { class: 'hint' }, t.result.inward), button);
  }
  return h('div', { class: 'none' }, ...out);
}
