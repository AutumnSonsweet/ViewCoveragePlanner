import { t } from '../../text/index.ts';
import { type CommandId, command, runCommand } from '../commands.ts';
import { h } from '../dom.ts';
import { on } from '../store.ts';

/** A button for a command, wherever it is put. */
export function commandButton(id: CommandId, kind: 'go' | 'btn'): HTMLButtonElement {
  const button = h('button', { type: 'button', class: kind });
  button.addEventListener('click', () => runCommand(id));
  on(['model', 'planned', 'rest', 'busy', 'errors', 'language'], (state) => {
    button.disabled = !(command(id).enabled?.(state) ?? true);
    button.textContent = t.commands[id];
  });
  return button;
}
