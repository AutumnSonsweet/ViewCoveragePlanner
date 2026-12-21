/** Pictures from every camera: what is in them is what the cameras exported see. */
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { buildBvh, occluder } from '../../src/core/bvh.ts';
import { type Camera, cameraBasis, DEG } from '../../src/core/camera.ts';
import { toGlb } from '../helpers/files.ts';
import { type Picture, readPng } from '../helpers/png.ts';
import { holeCylinder } from '../helpers/shapes.ts';
import { unzip } from '../helpers/zip.ts';
import { Planner } from './page.ts';

const part = holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 64, 8);
const bvh = buildBvh(part.positions, part.indices);
const SMALL = { views: 3, candidates: 200, samples: 4000, checkSamples: 8000 };

async function planPart(app: Planner, size: [number, number]): Promise<void> {
  await app.open();
  await app.import({ name: 'part.glb', bytes: toGlb(part) });
  await expect(app.tree).toContainText('part.glb');
  await app.page.locator('#more-fold').click();
  for (const [name, value] of Object.entries(SMALL)) await app.field(name).fill(String(value));
  await app.field('resolution').first().fill(String(size[0]));
  await app.field('resolution').last().fill(String(size[1]));
  await app.start.click();
  await app.planned();
}

const dialog = (page: Page) => page.getByRole('dialog', { name: '批量渲染' });
const openDialog = (page: Page) =>
  page.locator('#next').getByRole('button', { name: '批量渲染' }).click();

async function rendered(page: Page): Promise<Map<string, Picture>> {
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 90_000 }),
    dialog(page).getByRole('button', { name: '渲染' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('part-images.zip');
  const files = unzip(readFileSync(await file.path()));
  return new Map([...files].map(([name, bytes]) => [name, readPng(bytes)]));
}

/** The share of pixels, of a grid of them, where the picture has the model and the camera has not. */
function mismatch(camera: Camera, { width, height, pixels }: Picture): number {
  const { forward, right, up } = cameraBasis(camera);
  const tan = Math.tan((camera.fovY * DEG) / 2);
  const step = 7;
  let wrong = 0;
  let all = 0;
  for (let y = 3; y < height; y += step)
    for (let x = 3; x < width; x += step) {
      const sx = ((2 * (x + 0.5)) / width - 1) * tan * camera.aspect;
      const sy = (1 - (2 * (y + 0.5)) / height) * tan;
      const [dx, dy, dz] = [0, 1, 2].map((a) => forward[a] + sx * right[a] + sy * up[a]);
      const [ox, oy, oz] = camera.position;
      const hit = occluder(bvh, ox, oy, oz, dx, dy, dz, 1e6) >= 0;
      if (hit !== pixels[4 * (y * width + x) + 3] > 127) wrong++;
      all++;
    }
  return wrong / all;
}

/** The cameras, as the file they are exported in has them. */
async function exported(page: Page): Promise<Camera[]> {
  await page.locator('#next').getByRole('button', { name: '导出相机参数' }).click();
  const box = page.getByRole('dialog', { name: '导出相机参数' });
  await box.getByLabel('格式').selectOption('json');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    box.getByRole('button', { name: '导出' }).click(),
  ]);
  const { cameras } = JSON.parse(readFileSync(await file.path(), 'utf8'));
  return cameras.map((c: Record<string, unknown>) => ({ ...c, fovY: c.fov_y })) as Camera[];
}

test('a picture from every camera, in each shading, as its parameters say', async ({ page }) => {
  const app = new Planner(page);
  await planPart(app, [400, 300]);
  const cameras = await exported(page);
  for (const shading of ['模型材质', '素模', '覆盖次数']) {
    await openDialog(page);
    await expect(dialog(page)).toContainText('3 张 PNG，400 × 300 像素');
    await dialog(page).getByLabel('着色').selectOption({ label: shading });
    await dialog(page).getByLabel('透明').check();
    const pictures = await rendered(page);
    expect([...pictures.keys()]).toEqual(
      [1, 2, 3].map((i) => `images/view_${String(i).padStart(3, '0')}.png`),
    );
    [...pictures.values()].forEach((picture, i) => {
      expect([picture.width, picture.height, picture.channels]).toEqual([400, 300, 4]);
      expect(mismatch(cameras[i], picture), `${shading} ${i + 1}`).toBeLessThan(0.002);
    });
  }
  // The settings used last are the ones offered; a colour behind the model fills the rest.
  await openDialog(page);
  await expect(dialog(page).getByLabel('着色')).toHaveValue('coverage');
  await dialog(page).getByLabel('背景颜色').fill('#336699');
  const [first] = (await rendered(page)).values();
  expect(first.channels).toBe(3);
  expect([...first.pixels.subarray(0, 3)]).toEqual([0x33, 0x66, 0x99]);
  app.expectQuiet();
});

test('a picture larger than a tile is whole', async ({ page }) => {
  const app = new Planner(page);
  await planPart(app, [3000, 2500]);
  const cameras = await exported(page);
  await openDialog(page);
  await dialog(page).getByLabel('着色').selectOption('plain');
  const pictures = [...(await rendered(page)).values()];
  expect(pictures).toHaveLength(3);
  pictures.forEach((picture, i) => {
    expect([picture.width, picture.height]).toEqual([3000, 2500]);
    expect(mismatch(cameras[i], picture)).toBeLessThan(0.0005);
  });
  app.expectQuiet();
});

test('rendering can be given up', async ({ page }) => {
  const app = new Planner(page);
  await planPart(app, [8000, 8000]);
  await openDialog(page);
  await dialog(page).getByRole('button', { name: '渲染' }).click();
  await expect(app.progress).toContainText('正在渲染');
  await expect(app.start).toBeDisabled();
  await app.progress.getByRole('button', { name: '取消' }).click();
  await expect(app.progress).toBeHidden();
  await expect(app.start).toBeEnabled();
  await app.row(2).click();
  await expect(app.row(2)).toHaveAttribute('aria-selected', 'true');
  app.expectQuiet();
});
