/** Several panels of which one is in sight, and the buttons that choose it. */
import { t } from '../../text/index.ts';
import { h } from '../dom.ts';
import { on } from '../store.ts';

/** The panels by the names they have in `text/`. */
export type PanelName = 'parameters' | 'result' | 'cameras';

export interface Switcher {
  element: HTMLElement;
  open: (name: PanelName) => void;
}

/** @param chosen told of every press on a button, of the one that is open already as well */
export function switcher(
  panels: [PanelName, HTMLElement][],
  chosen: (name: PanelName) => void,
): Switcher {
  const buttons = panels.map(([name, panel]) => {
    panel.id = `phone-${name}`;
    panel.setAttribute('role', 'tabpanel');
    const button = h('button', { type: 'button', role: 'tab', 'aria-controls': panel.id });
    button.addEventListener('click', () => {
      open(name);
      chosen(name);
    });
    return button;
  });
  const open = (name: PanelName) => {
    panels.forEach(([each, panel], i) => {
      panel.hidden = each !== name;
      buttons[i].setAttribute('aria-selected', String(each === name));
    });
  };
  on(['language'], () => {
    panels.forEach(([name, panel], i) => {
      buttons[i].textContent = t.phone[name];
      panel.setAttribute('aria-label', t.phone[name]);
    });
  });
  open(panels[0][0]);
  return { element: h('div', { class: 'phone-tabs', role: 'tablist' }, ...buttons), open };
}
