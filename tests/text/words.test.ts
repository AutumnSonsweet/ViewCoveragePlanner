/** The words of both languages: none missing, none in the other language, and those of the page. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { en } from '../../src/text/en.ts';
import { languageOf } from '../../src/text/index.ts';
import { zh } from '../../src/text/zh.ts';

const CHINESE = /[\u3001-\u303f\u4e00-\u9fff\uff01-\uff5e]/;

/** Every text by its path; of one that is made of parts, the code that makes it. */
function* textsOf(words: object, path = ''): Generator<[string, string]> {
  for (const [key, value] of Object.entries(words)) {
    const at = path ? `${path}.${key}` : key;
    if (typeof value === 'object') yield* textsOf(value, at);
    else yield [at, String(value)];
  }
}

const chinese = new Map(textsOf(zh));
const english = new Map(textsOf(en));

it('has every text in both languages', () => {
  expect([...english.keys()].sort()).toEqual([...chinese.keys()].sort());
  expect([...english, ...chinese].filter(([, text]) => text.trim() === '')).toEqual([]);
});

it('has no Chinese in the English, but for the name of the language', () => {
  const left = [...english].filter(([, text]) => CHINESE.test(text)).map(([path]) => path);
  expect(left).toEqual(['other']);
});

it('starts the words of the page with a capital, and goes on without', () => {
  const named = [...english].filter(([path]) => /^(page|menus|commands|steps|causes)\./.test(path));
  const not = named.filter(([, text]) => !text.includes('=>') && !/^([A-Z°]|px)/.test(text));
  expect(not).toEqual([]);
  const capitals = /^\S+(?: \S+)* (?!R\b|BVH\b|X\b)[A-Z]/;
  expect(named.filter(([, text]) => !text.includes('=>') && capitals.test(text))).toEqual([]);
});

it('knows every text marked on the page, which stands there in Chinese', () => {
  const page = readFileSync(resolve(import.meta.dirname, '../../index.html'), 'utf8');
  const texts = [...page.matchAll(/ data-t="([^"]+)"[^>]*>(?:<input [^>]*>)?([^<]*)/g)];
  const labels = [...page.matchAll(/ data-t-label="([^"]+)"[^>]*? aria-label="([^"]*)"/g)];
  expect(texts.length).toBeGreaterThan(40);
  expect(labels.length).toBeGreaterThan(20);
  for (const [, path, text] of [...texts, ...labels])
    expect([path, chinese.get(path)]).toEqual([path, text.trim()]);
});

it.each([
  [['zh-CN', 'en'], 'zh'],
  [['zh_TW.UTF-8'], 'zh'],
  [['en-GB', 'zh-CN'], 'en'],
  [['fr-FR', 'zh-CN', 'en'], 'zh'],
  [['fr-FR'], 'en'],
  [[undefined], 'en'],
])('%j is spoken to in %s', (tags, language) => {
  expect(languageOf(tags)).toBe(language);
});
