/**
 * The cameras of the plan as small pictures of what each sees, as the Photos pane of Metashape
 * has them. They are drawn one after the other, once they come into sight, and never while the
 * view is being turned: it is the same graphics card.
 */
import type { CameraEntry } from '../app/document.ts';
import { percent } from '../app/text.ts';
import type { Camera } from '../core/camera.ts';
import { t } from '../text/index.ts';
import { page } from './commands.ts';
import { h } from './dom.ts';

/** No more pictures than this are kept; those seen longest ago are drawn again when needed. */
const MOST_KEPT = 300;
/** How long the view has to be still before the next is drawn. */
const STILL_MS = 120;
/** How wide a picture may be, in heights; what is wider gets lower. */
const WIDEST = 2;

interface Shot {
  canvas: HTMLCanvasElement;
  camera: Camera;
}

export interface Shots {
  element: HTMLElement;
  /** What the cameras see has changed: no old picture stays. */
  renew: () => void;
  close: () => void;
}

/**
 * @param list that scrolls them
 * @param nameOf what is written below the picture of a camera
 */
export function makeShots(
  list: HTMLElement,
  entries: CameraEntry[],
  cameras: Camera[],
  nameOf: (entry: CameraEntry) => string,
): Shots {
  /** In sight and without a picture, and those that have one, the one seen last at the end. */
  const wanted = new Set<Shot>();
  const kept = new Set<Shot>();
  const seen = new Set<Shot>();
  const shots = new Map<Element, Shot>();
  let round = 0;
  let drawing = false;
  let closed = false;

  let total = 0;
  const cells = entries.map((entry, i) => {
    total += entry.new_coverage;
    const canvas = h('canvas', { 'aria-hidden': 'true' });
    canvas.width = canvas.height = 0;
    canvas.style.aspectRatio = String(cameras[i].aspect);
    canvas.classList.toggle('wide', cameras[i].aspect > WIDEST);
    const cell = h(
      'div',
      {
        class: 'shot',
        role: 'option',
        'data-camera': i,
        title: t.table.shot(percent(entry.new_coverage), percent(total)),
      },
      h('div', { class: 'picture' }, canvas),
      h('span', {}, nameOf(entry)),
      h('span', {}, `+${percent(entry.new_coverage)}`),
    );
    shots.set(cell, { canvas, camera: cameras[i] });
    return cell;
  });
  const element = h(
    'div',
    { class: 'shots', role: 'listbox', 'aria-label': t.page.cameras },
    ...cells,
  );
  // All as wide as the picture of the first: a plan has one size of picture.
  element.style.setProperty('--aspect', String(Math.min(WIDEST, cameras[0]?.aspect ?? 1)));

  const drop = (shot: Shot) => {
    shot.canvas.width = shot.canvas.height = 0;
    kept.delete(shot);
  };
  const want = (shot: Shot) => {
    if (kept.delete(shot)) kept.add(shot);
    else wanted.add(shot);
  };
  const draw = async () => {
    if (drawing) return;
    drawing = true;
    while (!closed) {
      const [next] = wanted;
      if (!next) break;
      const wait = page.drawnAt() + STILL_MS - performance.now();
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        continue;
      }
      const { canvas, camera } = next;
      const now = round;
      const scale = Math.min(devicePixelRatio, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      const picture = await page.picture(camera, width, height).catch(() => null);
      // Changed meanwhile, it is drawn anew; not drawn at all, when the view tells that it can be.
      if (now !== round) continue;
      wanted.delete(next);
      if (!picture || closed) continue;
      canvas.width = width;
      canvas.height = height;
      // Kept in plain memory: written once, hundreds of them are no work for the graphics card.
      canvas.getContext('2d', { willReadFrequently: true })?.putImageData(picture, 0, 0);
      kept.add(next);
      for (const old of kept) {
        if (kept.size <= MOST_KEPT) break;
        if (!seen.has(old)) drop(old);
      }
    }
    drawing = false;
  };
  const watch = new IntersectionObserver(
    (changes) => {
      for (const { target, isIntersecting } of changes) {
        const shot = shots.get(target) as Shot;
        if (isIntersecting) {
          seen.add(shot);
          want(shot);
        } else {
          seen.delete(shot);
          wanted.delete(shot);
        }
      }
      draw();
    },
    // Half a panel ahead of the scrolling.
    { root: list, rootMargin: '50% 0px' },
  );
  for (const cell of cells) watch.observe(cell);

  return {
    element,
    renew: () => {
      round++;
      for (const shot of kept) drop(shot);
      for (const shot of seen) want(shot);
      draw();
    },
    close: () => {
      closed = true;
      watch.disconnect();
    },
  };
}
