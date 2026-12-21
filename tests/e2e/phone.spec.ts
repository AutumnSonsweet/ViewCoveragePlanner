/** Where the page is too narrow for its columns: what most people come for, with a finger. */
import { expect, type Page, test } from '@playwright/test';
import { Planner } from './page.ts';

test.use({ viewport: { width: 360, height: 640 }, hasTouch: true });

/** What does not fit the screen, and what is too low for a finger. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight) out.push('page scrolls');
    for (const element of document.querySelectorAll<HTMLElement>('.phone *, dialog[open] *')) {
      const box = element.getBoundingClientRect();
      if (!element.checkVisibility() || box.width === 0) continue;
      const name = `${element.tagName} ${element.className} ${element.textContent.trim()}`;
      if (box.right > innerWidth + 1 && !element.closest('.scroll'))
        out.push(`past the edge: ${name}`);
      const pressed = element.matches('button:not(.drawer-handle), select, .in, label:has(input)');
      if (pressed && box.height < 43.5) out.push(`low: ${name}`);
    }
    return out;
  });

test('opens, plans, shows a camera, exports', async ({ page }) => {
  const app = new Planner(page);
  const panel = (name: string) => page.locator('.phone-tabs').getByRole('tab', { name }).tap();
  const action = (name: string) => page.locator('.phone-actions button', { hasText: name }).tap();
  await app.open();
  await expect(page.locator('#view')).toBeVisible();
  await expect(page.locator('.phone-share b')).toHaveText('88.7%');
  expect(await faults(page)).toEqual([]);

  const chosen = page.waitForEvent('filechooser');
  await page.locator('.phone-row button', { hasText: '导入模型' }).tap();
  expect(await (await chosen).element().getAttribute('accept')).toBe('');
  await app.field('views').fill('4');
  expect(await faults(page)).toEqual([]);
  await action('开始规划');
  await app.planned();
  await expect(app.big).toBeVisible();
  await expect(page.locator('.sub')).toContainText('4 台相机');
  expect(await faults(page)).toEqual([]);

  await page.locator('.cause .name').first().tap();
  await expect(page.locator('#view')).toBeVisible();
  await panel('相机');
  await expect
    .poll(() => page.locator('.shot canvas').evaluateAll((all) => all.map((e) => e.clientWidth)))
    .not.toContain(0);
  await page.locator('.shot').nth(1).tap();
  await expect(page.locator('.phone-step > span')).toHaveText('相机 2');
  await page.getByRole('button', { name: '下一台相机' }).tap();
  await expect(page.locator('.phone-step > span')).toHaveText('相机 3');
  expect(await faults(page)).toEqual([]);

  await action('导出相机参数');
  expect(await faults(page)).toEqual([]);
  const download = page.waitForEvent('download');
  await page.locator('#dialog .go').tap();
  expect((await download).suggestedFilename()).toBe('cameras.py');

  await page.locator('.phone-menu').tap();
  expect(await faults(page)).toEqual([]);
  await page.locator('#dialog').getByRole('button', { name: 'English' }).tap();
  await expect(page.locator('.phone-actions .go')).toHaveText('Plan cameras');
  expect(await faults(page)).toEqual([]);
  app.expectQuiet();
});

test('goes over to the drawer as the window is narrowed, and back, with all that was there', async ({
  page,
}) => {
  const large = { width: 1280, height: 720 };
  /** Where the parts of the large page are, and what they say. */
  const parts = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body [id]:not([id^="phone-"])')]
        .filter((e) => e.checkVisibility() && !e.closest('.phone, dialog'))
        .map((e) => {
          const { x, y, width, height } = e.getBoundingClientRect();
          // biome-ignore lint/performance/useDomNodeTextContent: only what can be seen counts.
          const text = e.tagName === 'CANVAS' ? '' : e.innerText;
          return `${e.id} ${[x, y, width, height].map(Math.round)} ${text}`;
        }),
    );
  await page.setViewportSize(large);
  const app = new Planner(page);
  await app.open();
  await app.field('views').fill('5');
  await app.start.click();
  await app.planned();
  // One panel folded: it is whole in the drawer, and folded again after.
  await page.locator('#tree-title').click();
  await page.waitForTimeout(400);
  const before = await parts();
  expect(before.some((each) => each.startsWith('canvas'))).toBe(true);
  for (const width of [939, 600, 360]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(page.locator('.phone')).toBeVisible();
    await expect(page.locator('.phone-share b')).toHaveText(await app.big.innerText());
    await expect(page.locator('#tree')).toBeVisible();
    expect(await faults(page)).toEqual([]);
    await page.locator('.phone-tabs').getByRole('tab', { name: '相机' }).click();
    await expect(page.locator('.shot')).toHaveCount(5);
    expect(await faults(page)).toEqual([]);
    await page.locator('.phone-tabs').getByRole('tab', { name: '参数' }).click();
    await expect(app.field('views')).toHaveValue('5');
    await page.setViewportSize(large);
    await expect(page.locator('.phone')).toBeHidden();
    await expect.poll(parts).toEqual(before);
  }
  app.expectQuiet();
});

test('lies on its side with the model and the panels beside each other', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const app = new Planner(page);
  await app.open();
  const view = await page.locator('#view').boundingBox();
  const drawer = await page.locator('.drawer').boundingBox();
  expect((view?.x ?? 0) + (view?.width ?? 0)).toBeLessThanOrEqual((drawer?.x ?? 0) + 1);
  expect(await faults(page)).toEqual([]);
  app.expectQuiet();
});
