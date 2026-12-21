/**
 * The words people read. `t` holds them in the language in use: read it where a text is made, not
 * when a module is loaded, so that a text follows a change of language.
 */
import { en } from './en.ts';
import { type Words, zh } from './zh.ts';

export type { Words } from './zh.ts';

export const LANGUAGES = { zh, en };
export type Language = keyof typeof LANGUAGES;

export let language: Language = 'zh';
export let t: Words = zh;

export function speak(next: Language): void {
  language = next;
  t = LANGUAGES[next];
}

/** What went wrong, for people: in the language in use whenever it is said. */
export class Said extends Error {
  say: () => string;
  constructor(say: () => string) {
    super(say());
    this.say = say;
  }
}

/** The first of the tags a system gives for its languages that is spoken here; else English. */
export function languageOf(tags: readonly (string | undefined)[]): Language {
  for (const tag of tags) {
    if (tag && /^zh\b/i.test(tag.replace('_', '-'))) return 'zh';
    if (tag && /^en\b/i.test(tag.replace('_', '-'))) return 'en';
  }
  return 'en';
}
