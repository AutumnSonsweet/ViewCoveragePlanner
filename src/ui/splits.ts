/** The dividers between panels: dragged, moved with the arrow keys, set back with a double click. */

import { language } from '../text/index.ts';
import { page } from './commands.ts';
import { byId } from './dom.ts';
import { on } from './store.ts';
import { recall, remember } from './stored.ts';

/**
 * For each divider: the panel it sizes, along which axis, which way the panel grows as the
 * divider moves, the least the panel may be, and what the rest of the window keeps. `wordy`: the
 * least in English, which takes more room.
 */
const SPLITS = {
  left: { panel: 'left', axis: 'x', grows: 1, least: 240, wordy: 288, rest: 700 },
  right: { panel: 'right', axis: 'x', grows: -1, least: 240, wordy: 272, rest: 700 },
  tree: { panel: 'tree', axis: 'y', grows: 1, least: 60, wordy: 60, rest: 300 },
  table: { panel: 'table-pane', axis: 'y', grows: -1, least: 60, wordy: 60, rest: 260 },
} as const;
type Name = keyof typeof SPLITS;

const KEY = 'view-coverage-planner.layout';
const ARROWS: Record<string, number> = {
  ArrowLeft: -10,
  ArrowUp: -10,
  ArrowRight: 10,
  ArrowDown: 10,
};

export function setUpSplits(): void {
  const sizes = load();
  const bars = [...document.querySelectorAll<HTMLElement>('[data-split]')].map((bar) =>
    setUpSplit(bar, sizes),
  );
  const apply = () => {
    for (const each of bars) each();
  };
  addEventListener('resize', apply);
  on(['language'], apply);
  page.resetLayout = () => {
    for (const name of Object.keys(sizes)) delete sizes[name as Name];
    apply();
    keep(sizes);
  };
}

/** @returns what puts the size wanted into effect, as far as the window has room */
function setUpSplit(bar: HTMLElement, sizes: Partial<Record<Name, number>>): () => void {
  const name = bar.dataset.split as Name;
  const { panel: id, axis, grows, rest, ...narrow } = SPLITS[name];
  const panel = byId(id);
  const size = () => (axis === 'x' ? panel.offsetWidth : panel.offsetHeight);
  const place = (event: PointerEvent) => (axis === 'x' ? event.clientX : event.clientY);
  const within = (value: number) => {
    const least = narrow[language === 'en' ? 'wordy' : 'least'];
    const most = (axis === 'x' ? innerWidth : innerHeight) - rest;
    return Math.round(Math.max(least, Math.min(most, value)));
  };
  const apply = () => {
    const { style } = document.documentElement;
    const wanted = sizes[name];
    if (wanted === undefined) style.removeProperty(`--${name}`);
    else style.setProperty(`--${name}`, `${within(wanted)}px`);
    bar.setAttribute('aria-valuenow', String(size()));
  };
  const to = (value: number) => {
    sizes[name] = within(value);
    apply();
  };

  bar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    bar.setPointerCapture(event.pointerId);
    bar.classList.add('dragging');
    const from = place(event);
    const before = size();
    const move = (next: PointerEvent) => to(before + grows * (place(next) - from));
    const end = () => {
      bar.classList.remove('dragging');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('lostpointercapture', end);
      keep(sizes);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', end);
  });
  bar.addEventListener('keydown', (event) => {
    const by = ARROWS[event.key];
    if (by === undefined) return;
    event.preventDefault();
    to(size() + grows * by);
    keep(sizes);
  });
  bar.addEventListener('dblclick', () => {
    delete sizes[name];
    apply();
    keep(sizes);
  });
  return apply;
}

/** Storage may be off, or hold something else: the panels are then as the page draws them. */
function load(): Partial<Record<Name, number>> {
  const sizes: Partial<Record<Name, number>> = {};
  try {
    const stored = JSON.parse(recall(KEY) ?? '{}');
    for (const name of Object.keys(SPLITS) as Name[])
      if (Number.isFinite(stored?.[name])) sizes[name] = stored[name];
  } catch {}
  return sizes;
}

function keep(sizes: Partial<Record<Name, number>>): void {
  remember(KEY, JSON.stringify(sizes));
}
