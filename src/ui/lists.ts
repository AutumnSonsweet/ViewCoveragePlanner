/** The workspace tree and the table of cameras: the same cameras, selected together. */
import type { CameraEntry } from '../app/document.ts';
import { degrees, lengths, meshRemarks, missingText, percent } from '../app/text.ts';
import { t } from '../text/index.ts';
import { nameOf, select, step } from './actions.ts';
import { page } from './commands.ts';
import { byId, h } from './dom.ts';
import { makeShots, type Shots } from './shots.ts';
import { get, on, type Planned, type State, set } from './store.ts';
import { recall, remember } from './stored.ts';

export function setUpLists(): void {
  setUpTree();
  setUpTable();
}

function setUpTree(): void {
  const tree = byId('tree');
  const closed = new Set<string>();
  const fold = (key: string, level: string, ...content: (Node | string)[]) =>
    h(
      'div',
      {
        role: 'treeitem',
        class: `fold ${level}`,
        'aria-expanded': String(!closed.has(key)),
        'data-fold': key,
      },
      ...content,
    );

  const draw = ({ model, planned, given }: Parameters<Parameters<typeof on>[1]>[0]) => {
    if (!model) return tree.replaceChildren(h('div', { class: 'hint' }, t.tree.none));
    const { info } = model;
    const { inspection } = info;
    const remarks = meshRemarks(info);
    if (model.missing.length > 0) remarks.push({ serious: true, text: missingText(model.missing) });
    const rows: Node[] = [fold('model', 'model', h('span', { title: info.file }, info.file))];
    if (!closed.has('model')) {
      const size = h('span', {}, t.tree.size(inspection.triangles, inspection.watertight));
      rows.push(
        remarks.length > 0
          ? fold('mesh', 'l1', t.tree.mesh, size)
          : h('div', { role: 'treeitem', class: 'l1' }, t.tree.mesh, size),
      );
      if (remarks.length > 0 && !closed.has('mesh'))
        for (const { text, serious } of remarks)
          rows.push(
            h(
              'div',
              { role: 'treeitem', class: serious ? 'l2 remark serious' : 'l2 remark' },
              h('span', {}, text),
            ),
          );
      if (given) {
        const remove = h('button', { type: 'button', class: 'link' }, t.tree.remove);
        remove.addEventListener('click', () => set({ given: null }));
        const name = nameOf(given);
        const file = h('span', { title: name }, t.tree.file(name, given.count));
        rows.push(h('div', { role: 'treeitem', class: 'l1 given' }, t.tree.given, file, remove));
      }
      const cameras = planned?.outcome.document.cameras ?? [];
      if (cameras.length > 0) {
        rows.push(fold('cameras', 'l1', t.tree.cameras(cameras.length)));
        if (!closed.has('cameras'))
          for (const camera of cameras)
            rows.push(
              h(
                'div',
                { role: 'treeitem', class: 'l2', 'data-camera': camera.index - 1 },
                h('span', {}, t.tree.camera(camera.index)),
                h('span', {}, t.tree.azimuth(degrees(Math.round(camera.azimuth)))),
                h('span', {}, t.tree.elevation(degrees(Math.round(camera.elevation)))),
              ),
            );
      }
    }
    tree.replaceChildren(...rows);
    mark(tree, shown);
  };

  let shown: number | null = null;
  let state: Parameters<typeof draw>[0] | null = null;
  on(['model', 'planned', 'given', 'language'], (next) => {
    state = next;
    draw(next);
  });
  on(['selected', 'planned'], ({ selected }) => {
    shown = selected;
    mark(tree, shown);
  });
  tree.addEventListener('click', (event) => {
    const key = (event.target as Element).closest<HTMLElement>('[data-fold]')?.dataset.fold;
    if (!key || !state) return;
    if (!closed.delete(key)) closed.add(key);
    draw(state);
  });
  listen(tree);
}

/** The column that tells the distance. */
const DISTANCE = 3;

const LISTED = 'view-coverage-planner.cameras';

/** The cameras under the view, as a table or as small pictures. */
function setUpTable(): void {
  const table = byId('table');
  const choices = [...byId('listed').querySelectorAll('input')];
  let shots: Shots | null = null;
  on(['planned', 'listed', 'language'], ({ planned, listed }) => {
    shots?.close();
    shots = null;
    for (const input of choices) input.checked = input.value === listed;
    if (!planned) {
      table.replaceChildren(h('p', { class: 'hint' }, t.table.none));
      return;
    }
    if (listed === 'list') return table.replaceChildren(tableOf(planned));
    const { document, views } = planned.outcome;
    const { cameras } = document;
    shots = makeShots(table, cameras, views, (camera) =>
      t.table.shotName(numberOf(camera, cameras)),
    );
    table.replaceChildren(shots.element);
  });
  page.renewShots = () => shots?.renew();
  for (const input of choices)
    input.addEventListener('change', () => {
      set({ listed: input.value as State['listed'] });
      remember(LISTED, input.value);
      mark(table, get().selected);
    });
  if (recall(LISTED) === 'shots') set({ listed: 'shots' });
  on(['selected', 'planned', 'language'], ({ selected }) => mark(table, selected));
  listen(table);
}

function tableOf({ outcome }: Planned): HTMLElement {
  const { cameras, model } = outcome.document;
  const inR = ({ distance }: CameraEntry) =>
    t.table.inR((distance / model.radius).toFixed(2), length(model.radius));
  let total = 0;
  const length = lengths(model.radius, model.units);
  const { camera, azimuth, elevation, distance, added, total: whole } = t.table;
  const head = [camera, azimuth, elevation, distance, added, whole];
  return h(
    'table',
    {},
    h('thead', {}, h('tr', {}, ...head.map((name) => h('th', { scope: 'col' }, name)))),
    h(
      'tbody',
      {},
      ...cameras.map((camera) => {
        total += camera.new_coverage;
        const cells = [
          numberOf(camera, cameras),
          degrees(camera.azimuth),
          degrees(camera.elevation),
          length(camera.distance),
          percent(camera.new_coverage),
          percent(total),
        ];
        return h(
          'tr',
          { 'data-camera': camera.index - 1 },
          ...cells.map((cell, i) => h('td', i === DISTANCE ? { title: inR(camera) } : {}, cell)),
        );
      }),
    ),
  );
}

/**
 * Where some cameras were there already and some are new, says of those that they were; and which
 * stand in a cavity.
 */
function numberOf({ index, source, in_cavity: inside }: CameraEntry, all: CameraEntry[]): string {
  const mixed = source === 'given' && all.some((camera) => camera.source !== 'given');
  const marks = [...(mixed ? [t.table.given] : []), ...(inside ? [t.table.inCavity] : [])];
  return marks.length > 0 ? t.table.marked(index, marks) : String(index);
}

/** Shows which camera is selected, and brings it into view. */
function mark(list: HTMLElement, camera: number | null): void {
  for (const row of list.querySelectorAll<HTMLElement>('[data-camera]')) {
    const chosen = row.dataset.camera === String(camera);
    row.setAttribute('aria-selected', String(chosen));
    if (!chosen) continue;
    // Only the list scrolls; `scrollIntoView` would move the panels around it as well.
    const head = list.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    const box = row.getBoundingClientRect();
    const view = list.getBoundingClientRect();
    if (box.top < view.top + head) list.scrollTop -= view.top + head - box.top;
    else if (box.bottom > view.top + list.clientHeight)
      list.scrollTop += box.bottom - view.top - list.clientHeight;
  }
}

function listen(list: HTMLElement): void {
  list.addEventListener('click', (event) => {
    const row = (event.target as Element).closest<HTMLElement>('[data-camera]');
    if (row) select(Number(row.dataset.camera));
  });
  // As a photo is opened in Metashape.
  list.addEventListener('dblclick', (event) => {
    if ((event.target as Element).closest('[data-camera]')) set({ tab: 'camera' });
  });
  list.addEventListener('keydown', (event) => {
    const aside = list.querySelector('.shots') !== null;
    if (event.key === 'ArrowDown' || (aside && event.key === 'ArrowRight')) step(1);
    else if (event.key === 'ArrowUp' || (aside && event.key === 'ArrowLeft')) step(-1);
    else return;
    event.preventDefault();
  });
}
