/** The cameras as small pictures: the same as through the camera, as many as needed, none old. */
import { expect, type Page, test } from '@playwright/test';
import { Planner } from './page.ts';
import { hole, openPart } from './part.ts';

const shots = (page: Page) => page.locator('#table .shot');
const turnTo = (page: Page, how: '列表' | '缩略图') =>
  page.locator('#listed').getByText(how, { exact: true }).click();

/** How many are drawn, and whether all in sight are. */
const drawn = (page: Page) =>
  page.evaluate(() => {
    const list = (document.getElementById('table') as HTMLElement).getBoundingClientRect();
    const all = [...document.querySelectorAll<HTMLCanvasElement>('.shot canvas')];
    const inSight = all.filter((canvas) => {
      const box = canvas.getBoundingClientRect();
      return box.bottom > list.top && box.top < list.bottom;
    });
    const done = (some: HTMLCanvasElement[]) => some.filter((each) => each.width > 0).length;
    return { count: done(all), whole: inSight.length > 0 && done(inSight) === inSight.length };
  });
const whole = (page: Page) => expect.poll(async () => (await drawn(page)).whole).toBe(true);

/** The mean difference between small pictures and the view through a camera, in levels of 255. */
async function apartFromView(page: Page): Promise<number[]> {
  const view = (await page.locator('#canvas canvas').screenshot()).toString('base64');
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvasOf = (width: number, height: number) => {
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width, height });
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('no canvas');
      context.imageSmoothingQuality = 'high';
      return context;
    };
    const { width, height } = image;
    const whole = canvasOf(width, height);
    whole.drawImage(image, 0, 0);
    const pixels = whole.getImageData(0, 0, width, height).data;
    // The picture ends where the grey round it starts, seen along a row and, clear of the line on
    // the left below it, its last column.
    const isGround = (x: number, y: number) => {
      const at = 4 * (y * width + x);
      return [0, 1, 2].every((c) => Math.abs(pixels[at + c] - 0xd4) < 3);
    };
    const span = (size: number, ground: (at: number) => boolean) => {
      let [from, to] = [0, size];
      while (ground(from)) from++;
      while (ground(to - 1)) to--;
      return [from, to - from];
    };
    const [x, w] = span(width, (at) => isGround(at, height >> 1));
    const [y, h] = span(height, (at) => isGround(x + w - 3, at));
    return [...document.querySelectorAll<HTMLCanvasElement>('.shot canvas')]
      .filter((canvas) => canvas.width > 0)
      .map((canvas) => {
        const small = canvasOf(canvas.width, canvas.height);
        small.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
        const a = small.getImageData(0, 0, canvas.width, canvas.height).data;
        const b = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
        let sum = 0;
        for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - (b?.[i] ?? 0));
        return sum / a.length;
      });
  }, view);
}

test('what the view through each camera shows', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.note.getByRole('button', { name: '关闭' }).click();
  await expect(page.locator('#table tbody tr')).toHaveCount(12);
  await turnTo(page, '缩略图');
  await expect(shots(page)).toHaveCount(12);
  await whole(page);

  // The same choosing as in the table: a click, two, the arrow keys.
  await shots(page).nth(2).click();
  await expect(shots(page).nth(2)).toHaveAttribute('aria-selected', 'true');
  await expect(app.tree.locator('[data-camera="2"]')).toHaveAttribute('aria-selected', 'true');
  await shots(page).nth(1).dblclick();
  const tab = page.locator('#tab-camera');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  for (let camera = 1; camera <= 4; camera++) {
    await expect(tab).toHaveText(`相机 ${camera + 1} 视图`);
    const apart = await apartFromView(page);
    expect(apart[camera]).toBeLessThan(3);
    expect(Math.min(...apart.filter((_, i) => i !== camera))).toBeGreaterThan(2 * apart[camera]);
    await page.locator('#table').press(camera % 2 ? 'ArrowRight' : 'ArrowDown');
  }

  // Not coloured any more, and with a cause marked, they are as the view is then.
  const menu = page.locator('#menubar');
  await menu.getByRole('menuitem', { name: '视图' }).click();
  await page.getByRole('menuitemcheckbox', { name: '显示覆盖次数' }).click();
  await whole(page);
  await expect.poll(async () => (await apartFromView(page))[5]).toBeLessThan(3);
  await app.cause('超出俯仰角范围').locator('.name').click();
  await tab.click();
  await whole(page);
  await expect.poll(async () => (await apartFromView(page))[5]).toBeLessThan(3);

  // Chosen once, they are there the next time.
  await page.reload();
  await expect(shots(page)).toHaveCount(12);
  await turnTo(page, '列表');
  await expect(page.locator('#table tbody tr')).toHaveCount(12);
  // In WebKit a screenshot adds a style, which the page's content policy refuses.
  app.expectQuiet(/Refused to apply a stylesheet/);
});

test('only those come to, and none of before', async ({ page }) => {
  const app = new Planner(page);
  await openPart(app);
  await expect(page.locator('#table .hint')).toBeVisible();
  await turnTo(page, '缩略图');
  await app.field('views').fill('80');
  await page.locator('#f-exact').check();
  await app.start.click();
  await app.planned();
  await expect(shots(page)).toHaveCount(80);
  await whole(page);
  expect((await drawn(page)).count).toBeLessThan(40);
  await page.locator('#table').evaluate((list) => {
    list.scrollTop = list.scrollHeight;
  });
  await whole(page);
  await expect(shots(page).last()).toBeInViewport();

  // As wide as the pictures asked for.
  await page.locator('[data-field="resolution"] input').first().fill('1920');
  await app.field('views').fill('5');
  await app.start.click();
  await app.planned();
  await expect(shots(page)).toHaveCount(5);
  await whole(page);
  const [width, height] = await shots(page)
    .locator('canvas')
    .first()
    .evaluate((canvas) => [canvas.clientWidth, canvas.clientHeight]);
  expect(width / height).toBeCloseTo(1920 / 1024, 1);

  await app.import({ name: 'again.glb', bytes: hole });
  await expect(app.tree).toContainText('again.glb');
  await expect(shots(page)).toHaveCount(0);
  app.expectQuiet();
});

test.describe('on a screen with more pixels', () => {
  test.use({ deviceScaleFactor: 2 });

  test('a picture keeps to its place', async ({ page }) => {
    await new Planner(page).open();
    await turnTo(page, '缩略图');
    await whole(page);
    const [canvas, place] = await page
      .locator('.picture')
      .first()
      .evaluate((box) => [
        box.querySelector('canvas')?.getBoundingClientRect().height,
        box.getBoundingClientRect().height,
      ]);
    expect(canvas).toBe(place);
  });
});
