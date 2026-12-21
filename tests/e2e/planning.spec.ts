/** From the sample to a plan for one's own model, and on to a better one. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { INITIAL, toArguments } from '../../src/app/params.ts';
import { run } from '../../src/cli/run.ts';
import { toDracoGlb, toMeshoptGlb } from '../helpers/compressed.ts';
import { toGlb, toGltfWithFile } from '../helpers/files.ts';
import { box, holeCylinder } from '../helpers/shapes.ts';
import { Planner } from './page.ts';

const hole = toGlb(holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 64, 8));
const SMALL = { candidates: 200, samples: 4000, checkSamples: 8000 };

test('the sample, another model, a plan, a camera, the causes, and a plan again', async ({
  page,
}) => {
  const app = new Planner(page);
  await app.open();
  await expect(app.note).toContainText('当前为示例模型');
  await expect(page.locator('#table tbody tr')).toHaveCount(12);

  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await expect(app.big).toHaveCount(0);
  await expect(app.note).toBeHidden();
  await expect(app.tip).toHaveText('下一步：单击“开始规划”');

  await page.locator('#more-fold').click();
  for (const [name, value] of Object.entries(SMALL)) await app.field(name).fill(String(value));
  await app.field('views').fill('5');
  // From above and below too, so that what is left is left by the angle.
  await page.locator('#limits-fold').click();
  await page.locator('[data-field="elevation"] input').first().fill('-90');
  await page.locator('[data-field="elevation"] input').last().fill('90');
  await app.field('maxIncidence').fill('40');
  await app.start.click();
  await app.planned();
  await expect(app.big).toHaveText(/^\d\d\.\d%$/);
  await expect(page.locator('#table tbody tr')).toHaveCount(5);

  // The tree, the table and the view show one selection.
  await app.row(3).click();
  await expect(app.tree.locator('[aria-selected="true"]')).toContainText('相机 3');
  await page.keyboard.press('Tab');
  await app.tree.locator('[data-camera="1"]').click();
  await expect(app.row(2)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(app.row(2)).toHaveAttribute('aria-selected', 'false');

  const incidence = app.cause('入射角超限');
  await incidence.getByRole('button', { name: '入射角超限' }).click();
  await expect(incidence).toHaveClass(/\bon\b/);
  await app.cause('相机数不足').locator('.name').click();
  await expect(incidence).not.toHaveClass(/\bon\b/);

  const before = Number.parseFloat((await app.big.textContent()) ?? '');
  await incidence.getByRole('button', { name: '改为 50° 重新规划' }).click();
  await app.planned();
  await expect(app.field('maxIncidence')).toHaveValue('50');
  expect(Number.parseFloat((await app.big.textContent()) ?? '')).toBeGreaterThan(before);
  app.expectQuiet();
});

test('a camera is selected by a click on it in the view, and let go by one beside it', async ({
  page,
}) => {
  const app = new Planner(page);
  await app.open();
  const canvas = page.locator('#canvas canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no view');
  // Somewhere on a line across the lower half there is a camera: the pointer says so.
  let found = false;
  for (let y = box.height * 0.5; y < box.height * 0.9 && !found; y += 40) {
    for (let x = 20; x < box.width - 20 && !found; x += 12) {
      await page.mouse.move(box.x + x, box.y + y);
      found = (await canvas.evaluate((e) => getComputedStyle(e).cursor)) === 'pointer';
    }
  }
  expect(found).toBe(true);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('#table [aria-selected="true"]')).toHaveCount(1);
  await expect(app.tree.locator('[aria-selected="true"]')).toHaveCount(1);
  // Turning the view is no click.
  await page.mouse.move(box.x + 30, box.y + box.height - 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 130, box.y + box.height - 60, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#table [aria-selected="true"]')).toHaveCount(1);
  app.expectQuiet();
});

test('the plan is the plan of the command line, to the last bit', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await page.locator('#more-fold').click();
  for (const [name, value] of Object.entries(SMALL)) await app.field(name).fill(String(value));
  await app.start.click();
  await app.planned();
  const onPage = JSON.parse(JSON.stringify(await app.outcome()));

  const folder = mkdtempSync(join(tmpdir(), 'vcp-e2e-'));
  writeFileSync(join(folder, 'part.glb'), hole);
  const options = toArguments({ ...INITIAL, ...SMALL }, 1);
  await run(['plan', 'part.glb', ...options], {
    stdout: () => {},
    stderr: () => {},
    cwd: folder,
    language: 'zh',
  });
  const written = JSON.parse(readFileSync(join(folder, 'part.vcp.json'), 'utf8'));
  rmSync(folder, { recursive: true, force: true });
  expect(onPage).toEqual(written);
});

test('the cameras and the coverage come first, the rest fills its place', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await app.holdBack(true);
  await app.start.click();
  await expect(app.big).toHaveText(/^\d\d\.\d%$/, { timeout: 90_000 });
  // Known at once: the share, the cameras and the colours. Still to come: the curve, the causes.
  await expect(app.progress).toBeHidden();
  await expect(page.locator('#table tbody tr')).toHaveCount(12);
  await expect(page.locator('#legend')).toBeVisible();
  await expect(page.locator('.chart-box, .causes')).toHaveText(['正在统计', '正在统计']);
  await expect(app.tip).toHaveText('正在统计未覆盖的原因');
  const places = () =>
    page
      .locator('.big, .sub, #result h3:nth-of-type(-n+2), .chart-box, .causes, #next, #table tr')
      .evaluateAll((all) =>
        all.map((element) => {
          const { x, y, width } = element.getBoundingClientRect();
          return [x, y, width];
        }),
      );
  const before = await places();
  // Meanwhile the page is free: a camera can be looked at.
  await app.row(3).click();
  await app.holdBack(false);
  await expect(page.locator('.chart-box svg')).toBeVisible({ timeout: 90_000 });
  await expect(app.cause('超出俯仰角范围')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#result')).not.toContainText('正在统计');
  await expect(app.row(3)).toHaveAttribute('aria-selected', 'true');
  expect(await places()).toEqual(before);
  app.expectQuiet();
});

test('another plan asked for before the causes are known, and given up', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await app.holdBack(true);
  await app.start.click();
  await expect(app.big).toBeVisible({ timeout: 90_000 });
  const share = await app.big.textContent();
  await app.field('views').fill('3');
  await app.start.click();
  await expect(app.progress).toBeVisible();
  await app.progress.getByRole('button', { name: '取消' }).click();
  await expect(app.progress).toBeHidden();
  await app.holdBack(false);
  await expect(app.cause('超出俯仰角范围')).toBeVisible({ timeout: 90_000 });
  await expect(app.big).toHaveText(share ?? '');
  await app.start.click();
  await app.planned();
  await expect(page.locator('#table tbody tr')).toHaveCount(3);
  // What it says to do about what is out of elevation brings more.
  const before = Number.parseFloat((await app.big.textContent()) ?? '');
  await app
    .cause('超出俯仰角范围')
    .getByRole('button', { name: /^放宽到 .*，重新规划$/ })
    .click();
  await app.planned();
  expect(Number.parseFloat((await app.big.textContent()) ?? '')).toBeGreaterThan(before);
  app.expectQuiet();
});

test('a plan given up leaves the last one, and the next is made as usual', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.field('views').fill('13');
  await expect(app.tip).toHaveText('参数已修改，单击“开始规划”更新结果');
  await app.start.click();
  await expect(app.progress).toContainText('候选相机可见性');
  await app.progress.getByRole('button', { name: '取消' }).click();
  await expect(app.progress).toBeHidden();
  await expect(app.big).toHaveText('88.7%');
  await expect(page.locator('#table tbody tr')).toHaveCount(12);
  await app.start.click();
  // Another model while planning: the plan is dropped, the model opened.
  await expect(app.progress).toContainText('候选相机可见性');
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await expect(app.progress).toBeHidden();
  await expect(app.start).toBeEnabled();
  app.expectQuiet();
});

test('a glTF with its buffer beside it, dropped on the window', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const { gltf, bin } = toGltfWithFile(box(1), 'cube.bin');
  const transfer = await page.evaluateHandle(
    (files) => {
      const data = new DataTransfer();
      for (const { name, bytes } of files) data.items.add(new File([new Uint8Array(bytes)], name));
      return data;
    },
    [
      { name: 'cube.bin', bytes: [...bin] },
      { name: 'cube.gltf', bytes: [...gltf] },
    ],
  );
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: transfer });
  await expect(page.locator('#drop')).toBeVisible();
  await page.dispatchEvent('body', 'drop', { dataTransfer: transfer });
  await expect(page.locator('#drop')).toBeHidden();
  await expect(app.tree).toContainText('cube.gltf');
  await expect(app.tree).toContainText('12 个三角面，水密');
  app.expectQuiet();
});

test('compressed models, by either compression', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.import({ name: 'meshopt.glb', bytes: await toMeshoptGlb(box(1)) });
  await expect(app.tree).toContainText('meshopt.glb');
  await expect(app.tree).toContainText('12 个三角面，水密');
  await app.import({ name: 'draco.glb', bytes: await toDracoGlb(box(1)) });
  await expect(app.tree).toContainText('draco.glb');
  await expect(app.tree).toContainText('12 个三角面，水密');
  app.expectQuiet();
});

/** The same .glb with the start of its buffer overwritten. */
function broken(glb: Uint8Array): Uint8Array {
  const out = glb.slice();
  const start = new DataView(out.buffer).getUint32(12, true) + 28;
  return out.fill(255, start, start + 40);
}

test('files that cannot be used: one line each, and what was there stays', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const text = (content: string) => new TextEncoder().encode(content);
  const cases = [
    {
      files: [{ name: 'photo.glb', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]) }],
      says: /^导入失败：photo\.glb：/,
    },
    { files: [{ name: 'empty.obj', bytes: new Uint8Array(0) }], says: /^导入失败：empty\.obj：/ },
    {
      files: [{ name: 'alone.gltf', bytes: toGltfWithFile(box(1), 'gone.bin').gltf }],
      says: /^导入失败：alone\.gltf：.*gone\.bin.*应与模型文件一起导入/,
    },
    {
      files: [
        { name: 'a.obj', bytes: text('v 0 0 0') },
        { name: 'b.obj', bytes: text('v 0 0 0') },
      ],
      says: '导入失败：包含 2 个模型文件（a.obj、b.obj），一次只能导入一个',
    },
    {
      files: [
        {
          name: 'squeezed.glb',
          bytes: broken(await toDracoGlb(box(1))),
        },
      ],
      says: /^导入失败：squeezed\.glb：文件损坏（KHR_draco_mesh_compression）/,
    },
  ];
  for (const { files, says } of cases) {
    await app.import(...files);
    await expect(app.note.locator('span')).toHaveText(says);
    await expect(app.tree).toContainText('marble_bust.glb');
    await expect(app.big).toHaveText('88.7%');
    await app.note.getByRole('button', { name: '关闭' }).click();
  }
  app.expectQuiet();
});

test('a wrong number is marked at once, and nothing moves', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const places = () =>
    page.evaluate(() =>
      ['start', 'f-preset', 'tip', 'table', 'result', 'view'].map((id) => {
        const { x, y, width, height } = (
          document.getElementById(id) as HTMLElement
        ).getBoundingClientRect();
        return id === 'tip' ? [x, y, height] : [x, y, width, height];
      }),
    );
  await page.locator('#limits-fold').click();
  const before = await places();
  await app.field('elevation').first().fill('80');
  await expect(page.locator('#field-error')).toHaveText('下限大于上限');
  await expect(app.start).toBeDisabled();
  await expect(app.tip).toHaveText('参数有误，改正后才能规划');
  expect(await places()).toEqual(before);
  await app.field('elevation').first().fill('-20');
  await expect(page.locator('#field-error')).toBeHidden();
  await expect(app.start).toBeEnabled();
  expect(await places()).toEqual(before);
});

test('the menus, by mouse and by keyboard', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const menubar = page.getByRole('menubar');
  await menubar.getByRole('menuitem', { name: '视图' }).click();
  await page.getByRole('menuitemcheckbox', { name: '显示覆盖次数' }).click();
  await expect(page.locator('#legend')).toBeHidden();
  await menubar.getByRole('menuitem', { name: '视图' }).press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: '上一台相机' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(app.row(1)).toHaveAttribute('aria-selected', 'true');
  await menubar.getByRole('menuitem', { name: '工作流程' }).click();
  await expect(page.getByRole('menuitem', { name: '取消计算' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  // 关于 links to the notices, which come with the page, and to the source.
  await menubar.getByRole('menuitem', { name: '帮助' }).click();
  await page.getByRole('menuitem', { name: '关于' }).click();
  const dialog = page.locator('#dialog');
  await expect(dialog.getByRole('link', { name: '第三方许可' })).toHaveAttribute(
    'href',
    './third-party-notices.txt',
  );
  await expect(dialog.getByRole('link', { name: '源代码' })).toHaveAttribute(
    'href',
    'https://github.com/AutumnSonsweet/ViewCoveragePlanner',
  );
  const notices = await page.request.get('./third-party-notices.txt');
  expect(await notices.text()).toContain('Copyright (C) 1993 by Sun Microsystems, Inc.');
});
