/** The menu bar, the toolbar and every button that carries a command. */
import { t } from '../text/index.ts';
import { type CommandId, command, ICONS, MENUS, runCommand, TOOLBAR } from './commands.ts';
import { byId, h, svg } from './dom.ts';
import { get, on } from './store.ts';

export function setUpMenus(): void {
  const bar = byId('menubar');
  const menus = MENUS.map(({ id, items }) => {
    const button = h(
      'button',
      {
        type: 'button',
        role: 'menuitem',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        'data-t': `menus.${id}`,
      },
      t.menus[id],
    );
    const menu = h('div', {
      class: 'menu',
      role: 'menu',
      'aria-label': t.menus[id],
      'data-t-label': `menus.${id}`,
      hidden: true,
    });
    const entry = h('div', {}, button, menu);
    const fill = () =>
      menu.replaceChildren(...items.map((id) => (id === null ? h('hr') : menuItem(id))));
    return { button, menu, entry, fill };
  });
  bar.append(...menus.map((menu) => menu.entry));

  let open = -1;
  const show = (index: number, focusFirst = false) => {
    menus.forEach(({ button, menu, fill }, i) => {
      const shown = i === index;
      if (shown && menu.hidden) fill();
      menu.hidden = !shown;
      button.setAttribute('aria-expanded', String(shown));
    });
    open = index;
    if (focusFirst) itemsOf(menus[index].menu)[0]?.focus();
  };
  menus.forEach(({ button, menu }, i) => {
    button.addEventListener('click', () => {
      // Safari does not focus what is clicked, and the keys go by the focus.
      button.focus();
      show(open === i ? -1 : i);
    });
    button.addEventListener('pointerenter', (event) => {
      if (open >= 0 && event.pointerType === 'mouse') show(i);
    });
    menu.addEventListener('click', (event) => {
      const item = (event.target as Element).closest<HTMLElement>('[data-command]');
      if (!item || item.getAttribute('aria-disabled') === 'true') return;
      show(-1);
      runCommand(item.dataset.command as CommandId);
    });
  });
  bar.addEventListener('keydown', (event) => {
    const at = menus.findIndex(({ entry }) => entry.contains(document.activeElement));
    if (at < 0) return;
    const items = itemsOf(menus[at].menu);
    const item = items.indexOf(document.activeElement as HTMLElement);
    const beside = (by: number) => (at + by + menus.length) % menus.length;
    if (event.key === 'ArrowDown') {
      if (open < 0) show(at, true);
      else items[(item + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp' && open >= 0)
      items[(item - 1 + items.length) % items.length]?.focus();
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const next = beside(event.key === 'ArrowRight' ? 1 : -1);
      if (open >= 0) show(next, true);
      else menus[next].button.focus();
    } else if (event.key === 'Escape' && open >= 0) {
      menus[at].button.focus();
      show(-1);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });
  addEventListener('pointerdown', (event) => {
    if (open >= 0 && !bar.contains(event.target as Node)) show(-1);
  });
  addEventListener('blur', () => show(-1));

  setUpButtons();
}

function itemsOf(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>('button')];
}

function menuItem(id: CommandId): HTMLElement {
  const { keys, enabled, checked } = command(id);
  const state = get();
  return h(
    'button',
    {
      type: 'button',
      role: checked ? 'menuitemcheckbox' : 'menuitem',
      tabindex: -1,
      'data-command': id,
      'aria-checked': checked ? String(checked(state)) : null,
      'aria-disabled': (enabled?.(state) ?? true) ? null : 'true',
    },
    h('span', { 'aria-hidden': 'true' }, checked?.(state) ? '✓' : ''),
    t.commands[id],
    keys ? h('kbd', {}, keys) : h('span'),
  );
}

function setUpButtons(): void {
  byId('toolbar').append(
    ...TOOLBAR.map((id) => {
      if (id === null) return h('hr');
      const { checked } = command(id);
      return h(
        'button',
        {
          type: 'button',
          'data-command': id,
          'data-t': `commands.${id}`,
          'aria-pressed': checked ? String(checked(get())) : null,
        },
        svg(
          'svg',
          { viewBox: '0 0 16 16', 'aria-hidden': 'true' },
          svg('path', { d: ICONS[id] ?? '' }),
        ),
        t.commands[id],
      );
    }),
  );
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('button[data-command]')].map(
    (button) => ({ button, id: button.dataset.command as CommandId }),
  );
  for (const { button, id } of buttons) button.addEventListener('click', () => runCommand(id));
  on(['model', 'planned', 'busy', 'errors'], (state) => {
    for (const { button, id } of buttons) button.disabled = !(command(id).enabled?.(state) ?? true);
  });
}
