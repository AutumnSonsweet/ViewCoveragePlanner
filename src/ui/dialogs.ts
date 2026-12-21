/** The boxes that open over the page. */
import { version } from '../../package.json';
import { t } from '../text/index.ts';
import { flipNormals } from './actions.ts';
import { byId, h } from './dom.ts';
import { get } from './store.ts';

export function showKeys(): void {
  const { commands, dialogs } = t;
  const list = [
    [commands.import, 'Ctrl+O'],
    [commands.start, 'Ctrl+Enter'],
    [dialogs.keysCancel, 'Esc'],
    [commands.home, '0'],
    [dialogs.keysStep, dialogs.keysStepWhere],
    [dialogs.keysMove, dialogs.keysMoveWith],
  ];
  showDialog(
    commands.keys,
    h(
      'table',
      {},
      ...list.map(([name, keys]) => h('tr', {}, h('td', {}, name), h('td', {}, keys))),
    ),
  );
}

const SOURCE = 'https://github.com/AutumnSonsweet/ViewCoveragePlanner';

export function showAbout(): void {
  const words = t.dialogs;
  const link = (href: string, text: string) => h('p', {}, h('a', { href, target: '_blank' }, text));
  showDialog(t.name, [
    ...[words.version(version), words.local, words.credits].map((line) => h('p', {}, line)),
    // THIRD_PARTY_NOTICES.md, put next to the page by vite.config.ts.
    link('./third-party-notices.txt', words.notices),
    link(SOURCE, words.source),
  ]);
}

/** Asks about a model that shows its back to every camera. */
export function askToFlip(): void {
  showDialog(t.dialogs.inward, h('p', {}, t.dialogs.inwardText), {
    label: t.commands.flip,
    other: t.dialogs.leave,
    run: () => {
      // A plan opened meanwhile may have had it turned over.
      if (!get().model?.info.flipped_normals) flipNormals();
    },
  });
}

/** What the main button of a dialog does. The dialog closes after it, unless it says `false`. */
export interface Action {
  label: string;
  /** The button that does nothing, where it is not just to cancel. */
  other?: string;
  run: () => unknown;
}

/** Opens a dialog: with an action and a button to cancel, or with one to close. */
export function showDialog(
  title: string,
  content: Node | Node[],
  action?: Action,
): { go: HTMLButtonElement | null } {
  const dialog = byId<HTMLDialogElement>('dialog');
  const close = h(
    'button',
    { type: 'button', class: 'btn' },
    action ? (action.other ?? t.cancel) : t.close,
  );
  close.addEventListener('click', () => dialog.close());
  const go = action ? h('button', { type: 'submit', class: 'go' }, action.label) : null;
  const form = h(
    'form',
    { novalidate: true, autocomplete: 'off' },
    h('h2', { id: 'dialog-title' }, title),
    ...[content].flat(),
    h('div', { class: 'actions' }, go, close),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (action && action.run() !== false) dialog.close();
  });
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.replaceChildren(form);
  if (!dialog.open) dialog.showModal();
  return { go };
}
