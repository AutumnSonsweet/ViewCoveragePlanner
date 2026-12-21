/**
 * The panels, folded to their title bars with a click on them, as the sections of VS Code's side
 * bar are. A column with nothing open in it is a strip of upright titles, as the tabs along
 * Blender's side bar.
 */
import { page } from './commands.ts';
import { byId } from './dom.ts';
import { isOpen, setFold } from './fold.ts';
import { recall, remember } from './stored.ts';

const KEY = 'view-coverage-planner.folded';
/** The places panels are in, each with the class `main` has when all of its panels are folded. */
const DOCKS = ['left', 'right', 'bottom'];

export function setUpPanels(): void {
  const main = byId('main');
  const bars = [...main.querySelectorAll<HTMLButtonElement>('[data-dock]')];
  const inDock = (dock?: string) => bars.filter((bar) => bar.dataset.dock === dock);
  const show = (bar: HTMLButtonElement, open: boolean) => {
    setFold(bar, open);
    bar.closest('.title')?.classList.toggle('folded', !open);
    for (const dock of DOCKS) main.classList.toggle(`no-${dock}`, !inDock(dock).some(isOpen));
  };
  const change = (bar: HTMLButtonElement, open: boolean) => {
    // Only here is the new size come to in steps; a divider is followed at once.
    main.classList.add('folding');
    show(bar, open);
    clearTimeout(settling);
    settling = window.setTimeout(() => main.classList.remove('folding'), 250);
    const folded = bars.filter((each) => !isOpen(each)).map((each) => each.id);
    remember(KEY, JSON.stringify(folded));
  };
  let settling = 0;

  const folded = load();
  for (const bar of bars) {
    show(bar, !folded.includes(bar.id));
    bar.addEventListener('click', () => change(bar, !isOpen(bar)));
  }
  page.openPanels = (id) => {
    for (const bar of bars) if (!isOpen(bar) && (!id || bar.id === id)) change(bar, true);
  };
}

function load(): unknown[] {
  try {
    const stored = JSON.parse(recall(KEY) ?? '[]');
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}
