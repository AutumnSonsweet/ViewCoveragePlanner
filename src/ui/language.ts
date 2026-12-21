/** The language of the page: the browser's at first, then as it is switched in the corner. */
import { LANGUAGES, type Language, languageOf, speak, t } from '../text/index.ts';
import { type } from './actions.ts';
import { byId } from './dom.ts';
import { on, set } from './store.ts';
import { recall, remember } from './stored.ts';

const KEY = 'view-coverage-planner.language';

/** Before any other part of the page: they write in the language set here. */
export function setUpLanguage(): void {
  const last = recall(KEY);
  use(last !== null && last in LANGUAGES ? (last as Language) : languageOf(navigator.languages));
  const button = byId('language');
  button.addEventListener('click', () => {
    const next = button.lang as Language;
    remember(KEY, next);
    use(next);
    // What is wrong with the form is said anew.
    type({});
  });
  on(['language'], ({ language }) => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : language;
    document.title = t.name;
    button.lang = language === 'zh' ? 'en' : 'zh';
    button.textContent = t.other;
    writeWords();
  });
}

function use(language: Language): void {
  speak(language);
  set({ language });
}

/** The words that stand on the page as it is: `data-t` names the text, `data-t-label` the label. */
function writeWords(): void {
  for (const element of document.querySelectorAll<HTMLElement>('[data-t]')) {
    const text = [...element.childNodes].find(
      (node): node is Text => node instanceof Text && node.data.trim() !== '',
    );
    const word = wordAt(element.dataset.t as string);
    if (text) text.data = text.data.replace(text.data.trim(), () => word);
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-t-label]'))
    element.setAttribute('aria-label', wordAt(element.dataset.tLabel as string));
}

/** @param path as `page.views`; a test holds those of the page against the words there are */
function wordAt(path: string): string {
  const word = path
    .split('.')
    .reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], t);
  return String(word);
}
