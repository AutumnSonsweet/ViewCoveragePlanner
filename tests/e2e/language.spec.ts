/** The page in English and in Chinese, and the change from one to the other. */
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { Planner } from './page.ts';

const open = async (page: Page, url?: string) => {
  const app = new Planner(page);
  await app.open(url);
  return app;
};

const HAN = /[\u3001-\u303f\u4e00-\u9fff\uff01-\uff5e]/;
const other = (page: Page) => page.locator('#language');

/** The text in sight and the labels, but for the button that names the other language. */
const words = (page: Page) =>
  page.evaluate(() => {
    const out = [document.title];
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      if (element.id === 'language' || !element.checkVisibility()) continue;
      for (const name of ['aria-label', 'title', 'placeholder'])
        out.push(element.getAttribute(name) ?? '');
      for (const node of element.childNodes) if (node instanceof Text) out.push(node.data);
    }
    return out.map((text) => text.trim()).filter((text) => text !== '');
  });

test.describe('with a browser in English', () => {
  test.use({ locale: 'en-US' });

  test('speaks English, changes over with everything kept, and remembers it', async ({ page }) => {
    const app = await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('View Coverage Planner');
    expect((await words(page)).filter((text) => HAN.test(text))).toEqual([]);

    await page.locator('#table tbody tr').nth(2).click();
    await page.locator('[data-field=views] input').fill('x');
    await expect(page.locator('#field-error')).toHaveText(
      'Must be a whole number between 1 and 1,000',
    );
    const share = await page.locator('.big').textContent();

    await other(page).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('视角覆盖规划器');
    await expect(page.locator('#field-error')).toHaveText('应为 1 到 1,000 之间的整数');
    await expect(page.locator('#start')).toHaveText('开始规划');
    await expect(page.locator('#toolbar [data-command=export]')).toHaveText('导出相机参数');
    await expect(page.locator('.big')).toHaveText(share as string);
    await expect(page.locator('#table tr[aria-selected=true] td').first()).toHaveText('3');
    await expect(page.locator('#tab-camera')).toHaveText('相机 3 视图');
    expect(
      (await words(page)).filter((text) => /\b(camera|coverage|model)s?\b/i.test(text)),
    ).toEqual([]);

    await page.reload();
    await expect(page.locator('#start')).toHaveText('开始规划');
    await expect(other(page)).toHaveText('English');
    await other(page).click();
    await expect(page.locator('#start')).toHaveText('Plan cameras');
    app.expectQuiet();
  });

  test('opens in the language its address asks for, until another is picked', async ({ page }) => {
    const app = await open(page, './?lang=zh');
    await expect(page.locator('#start')).toHaveText('开始规划');
    await other(page).click();
    await expect(page.locator('#start')).toHaveText('Plan cameras');
    await page.reload();
    await expect(page.locator('#start')).toHaveText('Plan cameras');
    app.expectQuiet();
  });

  test('exports the report in the language of the page', async ({ page }) => {
    await open(page);
    const report = async () => {
      await page.locator('#menubar > div > button').first().click();
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('.menu [data-command=report]').click(),
      ]);
      return readFileSync(await download.path(), 'utf8');
    };
    const english = await report();
    expect(english).toMatch(/^# Coverage report: marble_bust\.glb\n/);
    expect(english).not.toMatch(HAN);
    await other(page).click();
    expect(await report()).toMatch(/^# 覆盖报告：marble_bust\.glb\n/);
  });

  for (const [width, height, narrow] of [
    [1440, 900, false],
    [1280, 720, false],
    [1024, 768, false],
    [1440, 900, true],
  ] as const) {
    test(`has room at ${width}${narrow ? ' with the panels at their narrowest' : ''}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      if (narrow)
        await page.addInitScript(() =>
          localStorage.setItem('view-coverage-planner.layout', '{"left": 10, "right": 10}'),
        );
      await open(page);
      await page.locator('#limits-fold').click();
      await page.locator('#more-fold').click();
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        for (const element of document.querySelectorAll<HTMLElement>('button, label, h2, h3, th')) {
          if (!element.checkVisibility()) continue;
          const text = element.textContent.trim();
          const range = document.createRange();
          range.selectNodeContents(element);
          const words = range.getBoundingClientRect();
          if (words.height > 30 && !element.querySelector('div')) out.push(`two lines: ${text}`);
          if (words.right > element.getBoundingClientRect().right + 1) out.push(`cut: ${text}`);
        }
        for (const id of ['left', 'form', 'limits', 'result', 'next', 'toolbar', 'status']) {
          const element = document.getElementById(id) as HTMLElement;
          if (element.scrollWidth > element.clientWidth + 1) out.push(`past the edge: #${id}`);
        }
        const box = (id: string) =>
          (document.getElementById(id) as HTMLElement).getBoundingClientRect();
        const [note, legend] = [box('note'), box('legend')];
        if (note.left < legend.right && note.top < legend.bottom) out.push('note on legend');
        return out;
      });
      expect(wrong).toEqual([]);
    });
  }
});
