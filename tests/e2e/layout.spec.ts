/** The page at the sizes people have: all of it there, nothing cut off, nothing moving when used. */
import { expect, type Page, test } from '@playwright/test';
import { Planner } from './page.ts';

const SIZES = [
  [1440, 900],
  [1280, 720],
  [1280, 560],
  [1024, 768],
] as const;

/** What must stay where it is whatever is done; a list may scroll inside. */
const FIXED = [
  'menubar',
  'toolbar',
  'tree',
  'form',
  'f-preset',
  'start',
  'tabs',
  'view',
  'legend',
  'table',
  'result',
  'status',
];

const placesOf = (page: Page) =>
  page.evaluate(
    (ids) =>
      Object.fromEntries(
        ids.map((id) => {
          const box = (document.getElementById(id) as HTMLElement).getBoundingClientRect();
          return [id, [box.x, box.y, box.width, box.height].map((v) => Math.round(v * 10) / 10)];
        }),
      ),
    FIXED,
  );

/** Elements whose content does not fit in them, or that stick out of the window or their panel. */
const misfits = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${e.getAttribute('class') ?? ''} "${(e.textContent ?? '').trim().slice(0, 20)}"`;
    const { scrollWidth, scrollHeight } = document.documentElement;
    if (scrollWidth > innerWidth || scrollHeight > innerHeight) out.push('the page scrolls');
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (box.width < 2 || box.height < 2 || style.visibility === 'hidden') continue;
      if (element.closest('svg, option, dialog')) continue;
      const scrolls = element.closest('.scroll, .form, .tree, .result');
      if (box.right > innerWidth + 0.5 || box.left < -0.5) out.push(`outside: ${name(element)}`);
      if (!scrolls && box.bottom > innerHeight + 0.5) out.push(`below: ${name(element)}`);
      const inPanel = scrolls && scrolls !== element ? scrolls.getBoundingClientRect() : null;
      if (inPanel && box.right > inPanel.right + 0.5) out.push(`over its panel: ${name(element)}`);
      const text = [...element.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      if (text && element.scrollWidth > element.clientWidth + 1 && style.display !== 'inline')
        out.push(`cut off: ${name(element)} ${element.scrollWidth} > ${element.clientWidth}`);
    }
    return out;
  });

/** In the dialog that is open: what does not fit, and rows whose name and value are not level. */
const uneven = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const dialog = document.getElementById('dialog') as HTMLElement;
    for (const element of dialog.querySelectorAll<HTMLElement>('*')) {
      if (element.closest('select') && element.tagName !== 'SELECT') continue;
      const { width, right } = element.getBoundingClientRect();
      if (width > 0 && right > dialog.getBoundingClientRect().right - 10)
        out.push(`over the edge: ${element.tagName} ${element.textContent}`);
      if (element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0)
        out.push(`cut off: ${element.tagName} ${element.textContent}`);
    }
    const middle = (e: Element) => {
      const { top, bottom } = e.getBoundingClientRect();
      return (top + bottom) / 2;
    };
    const cells = [...dialog.querySelectorAll('.g > *')];
    for (let i = 0; i < cells.length; i += 2)
      if (Math.abs(middle(cells[i]) - middle(cells[i + 1])) > 1.5)
        out.push(`not level: ${cells[i].textContent}`);
    if (new Set(cells.filter((_, i) => i % 2).map((e) => e.getBoundingClientRect().x)).size > 1)
      out.push('values not in a column');
    return out;
  });

for (const [width, height] of SIZES) {
  test(`${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const app = new Planner(page);
    await app.open();
    expect(await misfits(page)).toEqual([]);
    // The first step and the result are in sight without scrolling.
    await expect(app.start).toBeInViewport({ ratio: 1 });
    await expect(app.big).toBeInViewport({ ratio: 1 });
    await expect(app.note.getByRole('button', { name: '导入模型' })).toBeInViewport({ ratio: 1 });

    // Panels line up: titles of the three columns, and the fields of the form.
    const lines = await page.evaluate(() => {
      const of = (selector: string, side: 'x' | 'right' | 'y') =>
        [
          ...new Set(
            [...document.querySelectorAll(selector)]
              .filter((e) => e.clientWidth > 0)
              .map((e) => Math.round(e.getBoundingClientRect()[side])),
          ),
        ].length;
      return {
        tops: of('#tree-title, #tabs, .right > .title', 'y'),
        names: of('#form .g > label:not(.rd), #f-goal, .head .rd, #more-fold', 'x'),
        fields: of('#f-preset, [data-field="views"], [data-field="maxIncidence"]', 'x'),
        ends: of(
          '#f-preset, [data-field="views"], [data-field="maxIncidence"], #limits-fold',
          'right',
        ),
      };
    });
    expect(lines).toEqual({ tops: 1, names: 1, fields: 1, ends: 1 });

    const before = await placesOf(page);
    const still = async (after: string) => {
      expect(await placesOf(page), after).toEqual(before);
      expect(await misfits(page), after).toEqual([]);
    };
    await app.note.getByRole('button', { name: '关闭' }).click();
    await still('closing the note');
    await app.row(5).click();
    await still('selecting a camera');
    await page.locator('#tab-camera').click();
    await expect(page.locator('#legend')).toBeHidden();
    await page.locator('#tab-model').click();
    await still('looking through it, and back');
    await app.cause('超出俯仰角范围').locator('.name').click();
    await still('marking a cause');
    for (const name of ['导出相机参数', '批量渲染', '评估现有相机']) {
      await page.locator('#toolbar').getByRole('button', { name }).click();
      const dialog = page.getByRole('dialog', { name });
      await expect(dialog).toBeInViewport({ ratio: 1 });
      expect(await uneven(page), name).toEqual([]);
      await still(name);
      await dialog.getByRole('button', { name: '取消' }).click();
      await expect(dialog).toBeHidden();
    }
    await app.field('views').fill('0');
    await still('a wrong number');
    await app.field('views').fill('13');
    await still('another number');
    await app.start.click();
    await expect(app.progress).toContainText('候选相机可见性');
    await still('planning');
    await app.progress.getByRole('button', { name: '取消' }).click();
    await still('giving up');
    await app.import({ name: 'notes.txt', bytes: new TextEncoder().encode('none') });
    await expect(app.note).toHaveClass(/error/);
    await still('a file that is no model');
    app.expectQuiet();
  });
}

test('the dividers move, hold their place, and go back', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const left = () => page.locator('#left').evaluate((e) => (e as HTMLElement).offsetWidth);
  const usual = await left();
  const bar = page.locator('[data-split="left"]');
  const box = await bar.boundingBox();
  if (!box) throw new Error('no divider');
  await page.mouse.move(box.x + 1, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 61, box.y + 200, { steps: 4 });
  await page.mouse.up();
  expect(await left()).toBe(usual + 60);
  await page.reload();
  await expect(app.big).toBeVisible();
  expect(await left()).toBe(usual + 60);
  await bar.focus();
  await page.keyboard.press('ArrowLeft');
  expect(await left()).toBe(usual + 50);
  // However far it is dragged, the view keeps its room.
  await page.setViewportSize({ width: 1024, height: 768 });
  expect(await page.locator('#view').evaluate((e) => e.clientWidth)).toBeGreaterThan(300);
  await page.setViewportSize({ width: 1440, height: 900 });
  await bar.dblclick();
  expect(await left()).toBe(usual);
});

const TITLES = ['工作区', '规划参数', '相机', '结果'];
const titleOf = (page: Page, name: string) => page.locator('.title').getByRole('button', { name });

test('the panels fold to their titles, give the view their room, and come back as they were', async ({
  page,
}) => {
  const app = new Planner(page);
  await app.open();
  const bar = page.locator('[data-split="left"]');
  await bar.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  const usual = await placesOf(page);
  const view = page.locator('#view');
  const size = async () => (await view.boundingBox()) as { width: number; height: number };
  const before = await size();

  // At every size on the way the picture fills the view, in its proportions.
  await page.evaluate(() => {
    const host = document.getElementById('canvas') as HTMLElement;
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    const sizes: number[][] = [];
    Object.assign(window, { sizes });
    // After that of the view, which came first.
    new ResizeObserver(() => {
      const { width, height } = canvas.getBoundingClientRect();
      sizes.push([
        Math.abs(host.clientWidth - width),
        Math.abs(host.clientHeight - height),
        Math.abs(canvas.width / canvas.height - width / height),
      ]);
    }).observe(host);
  });
  for (const name of TITLES) {
    await titleOf(page, name).click();
    await expect(titleOf(page, name)).toHaveAttribute('aria-expanded', 'false');
  }
  await expect.poll(async () => (await size()).width).toBe(1440 - 2 * 27);
  expect((await size()).height).toBeGreaterThan(before.height + 100);
  expect(await misfits(page)).toEqual([]);
  const off = await page.evaluate(() => (window as unknown as { sizes: number[][] }).sizes);
  expect(off.length).toBeGreaterThan(3);
  for (const each of off) expect(Math.max(...each)).toBeLessThan(0.01);

  await page.reload();
  await expect(page.locator('#legend')).toBeVisible();
  for (const name of TITLES)
    await expect(titleOf(page, name)).toHaveAttribute('aria-expanded', 'false');
  expect((await size()).width).toBe(1440 - 2 * 27);

  // One of a column opens the column; what needs a panel opens it.
  await titleOf(page, '工作区').click();
  await expect(app.tree).toBeVisible();
  await expect(titleOf(page, '规划参数')).toBeInViewport({ ratio: 1 });
  await titleOf(page, '工作区').click();
  await titleOf(page, '规划参数').click();
  await expect(page.locator('#f-preset')).toBeVisible();
  for (const name of ['工作区', '相机', '结果']) await titleOf(page, name).press('Enter');
  await expect(page.locator('.chart-box svg')).toBeVisible();
  await expect.poll(() => placesOf(page)).toEqual(usual);
  app.expectQuiet();
});
