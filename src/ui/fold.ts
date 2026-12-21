/** Parts of the page under a line that folds them away and back. */
import { byId } from './dom.ts';

/** Shows or hides what a button with `aria-controls` is for, and says so on the button. */
export function setFold(button: HTMLElement, open: boolean): void {
  button.setAttribute('aria-expanded', String(open));
  byId(button.getAttribute('aria-controls') ?? '').hidden = !open;
}

export function isOpen(button: HTMLElement): boolean {
  return button.getAttribute('aria-expanded') === 'true';
}
