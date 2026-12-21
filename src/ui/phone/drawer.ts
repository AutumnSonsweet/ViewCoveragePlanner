/** The model fills the screen; everything else is in a drawer pulled up over its lower part. */
import { t } from '../../text/index.ts';
import { h } from '../dom.ts';
import { on } from '../store.ts';
import { commandButton } from './command-button.ts';
import { type PanelName, switcher } from './switcher.ts';

export interface Drawer {
  element: HTMLElement;
  /** Brings the view, or what came of a plan, to the front. */
  show: (what: 'view' | 'result') => void;
}

/** How high the drawer stands: its buttons only, half of the room there is, or all of it. */
type Stop = 'low' | 'middle' | 'high';

const MIDDLE = 0.52;
/** A finger that moved less than this pressed what is under it. */
const PRESS = 8;
/** Pixels in a millisecond: faster than this, the drawer goes on the way it was thrown. */
const THROWN = 0.4;

export function drawer(view: HTMLElement, panels: [PanelName, HTMLElement][]): Drawer {
  const room = h('div', { class: 'drawer-room' });
  const tabs = switcher(panels, () => stop === 'low' && settle('middle'));
  const handle = h('button', { type: 'button', class: 'drawer-handle' });
  const head = h('div', { class: 'drawer-head' }, handle, tabs.element);
  const body = h('div', { class: 'drawer-body' }, ...panels.map(([, panel]) => panel));
  const actions = h(
    'div',
    { class: 'phone-actions' },
    commandButton('start', 'go'),
    commandButton('export', 'btn'),
  );
  const box = h('section', { class: 'drawer' }, head, body, actions);
  room.append(view, box);

  let stop: Stop = 'middle';
  const heightOf = (which: Stop) => {
    const low = head.offsetHeight + actions.offsetHeight + 1;
    if (which === 'low') return low;
    return which === 'high' ? room.clientHeight : Math.max(low, room.clientHeight * MIDDLE);
  };
  const settle = (which: Stop) => {
    stop = which;
    const height = heightOf(which);
    box.style.height = `${height}px`;
    handle.setAttribute('aria-expanded', String(which !== 'low'));
    // The view has what the drawer leaves; all of it covered, it stays as it was.
    if (which !== 'high') view.style.bottom = `${height}px`;
  };
  handle.addEventListener('click', () => settle(stop === 'middle' ? 'low' : 'middle'));
  drag(head, {
    start: () => box.offsetHeight,
    move: (height) => {
      box.style.height = `${Math.min(room.clientHeight, Math.max(heightOf('low'), height))}px`;
    },
    end: (height, speed) => {
      const stops: Stop[] = ['low', 'middle', 'high'];
      const ahead = stops.filter((each) =>
        speed > 0 ? heightOf(each) > height : heightOf(each) < height,
      );
      const thrown = speed > 0 ? ahead[0] : ahead.at(-1);
      const off = (each: Stop) => Math.abs(heightOf(each) - height);
      const nearest = stops.reduce((a, b) => (off(b) < off(a) ? b : a));
      settle(Math.abs(speed) > THROWN && thrown ? thrown : nearest);
    },
  });
  new ResizeObserver(() => settle(stop)).observe(room);
  on(['language'], () => handle.setAttribute('aria-label', t.phone.panel));

  return {
    element: room,
    show: (what) => {
      if (what === 'result') {
        tabs.open('result');
        if (stop === 'low') settle('middle');
      } else if (stop === 'high') settle('middle');
    },
  };
}

interface Drag {
  start: () => number;
  move: (height: number) => void;
  /** @param speed upwards, in pixels in a millisecond */
  end: (height: number, speed: number) => void;
}

/** Follows a finger up and down on an element, and leaves presses to what is in it. */
function drag(element: HTMLElement, { start, move, end }: Drag): void {
  let from: { y: number; height: number } | null = null;
  let last = { y: 0, at: 0, speed: 0 };
  let moved = false;
  const heightAt = (y: number) => (from ? from.height + from.y - y : 0);
  element.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    from = { y: event.clientY, height: start() };
    last = { y: event.clientY, at: event.timeStamp, speed: 0 };
    moved = false;
  });
  element.addEventListener('pointermove', (event) => {
    if (!from || !event.isPrimary) return;
    if (!moved) {
      if (Math.abs(event.clientY - from.y) < PRESS) return;
      moved = true;
      element.setPointerCapture(event.pointerId);
    }
    const passed = Math.max(1, event.timeStamp - last.at);
    last = { y: event.clientY, at: event.timeStamp, speed: (last.y - event.clientY) / passed };
    move(heightAt(event.clientY));
  });
  const finish = (event: PointerEvent) => {
    if (!from || !event.isPrimary) return;
    // Held still before it was let go, it was not thrown.
    const speed = event.timeStamp - last.at > 80 ? 0 : last.speed;
    if (moved) end(heightAt(last.y), speed);
    from = null;
  };
  element.addEventListener('pointerup', finish);
  element.addEventListener('pointercancel', finish);
  element.addEventListener(
    'click',
    (event) => {
      if (!moved) return;
      event.stopPropagation();
      event.preventDefault();
      moved = false;
    },
    true,
  );
}
