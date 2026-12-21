/**
 * The page where it is too narrow for its columns, as on a phone: the model, and everything else in
 * a drawer over its lower part. The panels are those of the large page, moved into other places;
 * what they do stays with them, and they go back when there is room again.
 */
import './phone.css';
import { percent } from '../../app/text.ts';
import { t } from '../../text/index.ts';
import { step } from '../actions.ts';
import { type CommandId, command, MENUS, runCommand } from '../commands.ts';
import { showDialog } from '../dialogs.ts';
import { byId, h, svg } from '../dom.ts';
import { isOpen, setFold } from '../fold.ts';
import { get, on, outdated, type State, set } from '../store.ts';
import { commandButton } from './command-button.ts';
import { type Drawer, drawer } from './drawer.ts';
import { Places } from './places.ts';

/** Narrower than the large page can be (`min-width` in style.css), or a phone lying on its side. */
const NARROW =
  '(max-width: 939px), (max-width: 1023px) and (max-height: 540px) and (pointer: coarse)';

export function setUpPhone(): void {
  const narrow = matchMedia(NARROW);
  let turn: ((on: boolean) => void) | null = null;
  const follow = () => {
    // Nothing of it is made until it is needed.
    if (narrow.matches) turn ??= make();
    turn?.(narrow.matches);
  };
  narrow.addEventListener('change', follow);
  follow();
}

/** Puts the page together, and gives what goes over to it and back. */
function make(): (on: boolean) => void {
  let here = false;
  const places = new Places();
  // Read before they are moved: what is in no document has no id.
  const view = byId('view');
  const table = byId('table');
  const note = places.for('note');
  const progress = places.for('progress');
  const { element, show } = drawer(h('section', { class: 'stage' }, places.for('view')), [
    ['parameters', h('div', { class: 'phone-scroll' }, modelPart(places), places.for('form'))],
    ['result', h('div', {}, places.for('result-pane'))],
    ['cameras', h('div', {}, places.for('table-pane'))],
  ]);
  const root = h('div', { class: 'phone' }, top(show), note, element, progress);
  view.append(covered(), stepper());
  document.body.prepend(root);

  // A press on a camera opens it: there is no second click here.
  table.addEventListener('click', (event) => {
    if (!here || !(event.target as Element).closest('[data-camera]')) return;
    set({ tab: 'camera' });
    show('view');
  });
  let before: State['planned'] = get().planned;
  on(['planned'], ({ planned }) => {
    // The plan that comes with the sample took no time: nobody asked for it.
    if (here && planned && planned.seconds !== null && planned !== before) show('result');
    before = planned;
  });
  on(['located'], ({ located }) => {
    if (here && located) show('view');
  });

  // Systems that do not know an ending grey the files out; what is in them is looked at anyway.
  const inputs = ['file', 'plan-file'].map((id) => byId<HTMLInputElement>(id));
  const accepted = inputs.map((input) => input.accept);
  let listed: State['listed'] = 'list';
  return (on) => {
    if (on === here) return;
    here = on;
    root.hidden = !on;
    document.documentElement.toggleAttribute('data-phone', on);
    inputs.forEach((input, i) => {
      input.accept = on ? '' : accepted[i];
    });
    if (on) {
      places.bring();
      for (const id of ['tree', 'form', 'result-pane', 'table']) byId(id).hidden = false;
      // Small pictures say more here than columns of angles. Without WebGL there are none.
      ({ listed } = get());
      if (!byId('listed').hidden) set({ listed: 'shots' });
    } else {
      places.putBack();
      for (const bar of document.querySelectorAll<HTMLElement>('[data-dock]'))
        setFold(bar, isOpen(bar));
      set({ listed });
    }
  };
}

/** What file is open, and what there is to say about it. */
function top(show: Drawer['show']): HTMLElement {
  const name = h('b');
  const about = h('span');
  on(['model', 'planned', 'errors', 'params', 'done', 'language'], (state) => {
    const { model, errors, done } = state;
    name.textContent = model?.info.file ?? t.name;
    const wrong = Object.keys(errors).length > 0;
    about.classList.toggle('bad', wrong && !done);
    if (done) about.textContent = done();
    else if (wrong) about.textContent = t.status.wrong;
    else if (outdated(state)) about.textContent = t.phone.changed;
    else if (model?.sample) about.textContent = t.phone.sample;
    else
      about.textContent = model
        ? t.tree.size(model.info.inspection.triangles, model.info.inspection.watertight)
        : '';
  });
  const menu = h(
    'button',
    { type: 'button', class: 'phone-menu' },
    svg(
      'svg',
      { viewBox: '0 0 16 16', 'aria-hidden': 'true' },
      svg('path', { d: 'M2 4h12M2 8h12M2 12h12' }),
    ),
  );
  menu.addEventListener('click', () => showMenu(show));
  on(['language'], () => menu.setAttribute('aria-label', t.phone.menu));
  return h('header', { class: 'phone-top' }, h('div', {}, name, about), menu);
}

function modelPart(places: Places): HTMLElement {
  const sample = commandButton('sample', 'btn');
  on(['model'], ({ model }) => {
    sample.hidden = model?.sample === true;
  });
  const buttons = h('div', { class: 'phone-row' }, commandButton('import', 'btn'), sample);
  return h('section', { class: 'phone-model' }, places.for('tree'), buttons);
}

/** Those that need keys or a command line are left out, and those in sight at all times. */
const NOT_HERE: CommandId[] = ['previous', 'next', 'deselect', 'keys', 'commandLine', 'layout'];

function showMenu(show: Drawer['show']): void {
  const item = (label: string, run: () => void, enabled = true, checked?: boolean) => {
    const button = h(
      'button',
      {
        type: 'button',
        disabled: !enabled,
        'aria-pressed': checked === undefined ? null : String(checked),
      },
      label,
    );
    button.addEventListener('click', () => {
      byId<HTMLDialogElement>('dialog').close();
      run();
    });
    return button;
  };
  const state = get();
  const groups = MENUS.map(({ id, items }) => {
    const here = items.filter((each) => each !== null && !NOT_HERE.includes(each)) as CommandId[];
    const buttons = here.map((each) => {
      const { enabled, checked } = command(each);
      const label = t.commands[each];
      const run = () => {
        if (id === 'view') show('view');
        runCommand(each);
      };
      return item(label, run, enabled?.(state) ?? true, checked?.(state));
    });
    if (id === 'help') buttons.push(item(t.other, () => byId('language').click()));
    return here.length > 0 && h('section', {}, h('h3', {}, t.menus[id]), ...buttons);
  });
  showDialog(t.phone.menu, h('div', { class: 'phone-items' }, ...groups));
}

/** The share covered, over the model. */
function covered(): HTMLElement {
  const share = h('b');
  const of = h('span');
  const box = h('div', { class: 'phone-share' }, share, of);
  on(['planned', 'tab', 'language'], ({ planned, tab }) => {
    const result = planned?.outcome.document.result;
    box.hidden = !result || result.views === 0 || tab === 'camera';
    share.textContent = result ? percent(result.coverage.exterior.coverage) : '';
    of.textContent = t.phone.covered;
  });
  return box;
}

/** For the camera selected: from one to the next, and between what it sees and where it is. */
function stepper(): HTMLElement {
  const arrow = (by: -1 | 1, path: string) => {
    const element = h(
      'button',
      { type: 'button', class: 'btn' },
      svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, svg('path', { d: path })),
    );
    element.addEventListener('click', () => step(by));
    return element;
  };
  const previous = arrow(-1, 'M10 3L5 8l5 5');
  const next = arrow(1, 'M6 3l5 5-5 5');
  const swap = h('button', { type: 'button', class: 'btn swap' });
  swap.addEventListener('click', () => set({ tab: get().tab === 'camera' ? 'model' : 'camera' }));
  const name = h('span');
  const box = h('div', { class: 'phone-step' }, previous, swap, next, name);
  on(['tab', 'selected', 'planned', 'language'], ({ tab, selected, planned }) => {
    const count = planned?.outcome.document.cameras.length ?? 0;
    box.hidden = selected === null;
    box.parentElement?.classList.toggle('through', tab === 'camera');
    if (selected === null) return;
    const through = tab === 'camera';
    previous.disabled = selected === 0;
    next.disabled = selected === count - 1;
    previous.setAttribute('aria-label', t.phone.previous);
    next.setAttribute('aria-label', t.phone.next);
    name.hidden = !through;
    name.textContent = t.tree.camera(selected + 1);
    swap.textContent = through ? t.phone.back : t.tabs.cameraOf(selected + 1);
  });
  return box;
}
