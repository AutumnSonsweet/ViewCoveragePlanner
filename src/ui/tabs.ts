/** The tabs over the view: round the model, or through the camera selected. */
import { degrees } from '../app/text.ts';
import { t } from '../text/index.ts';
import { step, type } from './actions.ts';
import { byId } from './dom.ts';
import { get, on, type State, set } from './store.ts';

const TABS: State['tab'][] = ['model', 'camera'];

/** Which axis of the model is up, in the corner of the view: the model turns at once. */
function setUpAxis(): void {
  const box = byId('up');
  const choices = [...box.querySelectorAll('input')];
  for (const input of choices)
    input.addEventListener('change', () => type({ upAxis: input.value as 'y' | 'z' }));
  on(['params', 'model', 'tab', 'busy'], ({ params, model, tab, busy }) => {
    box.hidden = model === null || tab === 'camera';
    for (const input of choices) {
      input.checked = input.value === params.upAxis;
      input.disabled = busy !== null;
    }
  });
}

export function setUpTabs(): void {
  const buttons = TABS.map((tab) => byId<HTMLButtonElement>(`tab-${tab}`));
  const [, camera] = buttons;
  const keys = byId('keys');
  on(['tab', 'selected', 'planned', 'language'], ({ tab, selected, planned }) => {
    camera.disabled = selected === null;
    camera.textContent = selected === null ? t.tabs.camera : t.tabs.cameraOf(selected + 1);
    buttons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(TABS[i] === tab));
    });
    byId('view').setAttribute('aria-labelledby', `tab-${tab}`);
    const entry = selected === null ? undefined : planned?.outcome.document.cameras[selected];
    keys.textContent =
      tab === 'camera' && entry
        ? t.tabs.cameraKeys(entry.width, entry.height, degrees(entry.fov_y))
        : t.tabs.keys;
  });
  setUpAxis();
  buttons.forEach((button, i) => {
    button.addEventListener('click', () => set({ tab: TABS[i] }));
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const other = buttons[1 - i];
      if (other.disabled) return;
      other.click();
      other.focus();
      event.preventDefault();
    });
  });
  // Wherever the focus went with a click on a tab or in the picture: Safari gives a button none.
  document.addEventListener('keydown', (event) => {
    const way = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (way === 0 || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const onTab = buttons.some((button) => button === document.activeElement);
    if (!onTab && !(get().tab === 'camera' && document.activeElement === document.body)) return;
    step(way);
    event.preventDefault();
  });
}
