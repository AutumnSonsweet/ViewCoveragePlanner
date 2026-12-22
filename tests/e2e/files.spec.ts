/** What goes in and out as files besides cameras: models that need a word, plans, reports. */
import { expect, type Page, test } from '@playwright/test';
import { INITIAL, toArguments } from '../../src/app/params.ts';
import { turned } from '../../src/core/mesh.ts';
import { toGlb, toStlBinary } from '../helpers/files.ts';
import { box, icosphere } from '../helpers/shapes.ts';
import { Planner } from './page.ts';
import { contents, hole, onCommandLine, openPart, SMALL } from './part.ts';

async function choose(page: Page, menu: string, item: string): Promise<void> {
  await page.locator('#menubar').getByRole('menuitem', { name: menu, exact: true }).click();
  await page.getByRole('menu', { name: menu }).getByText(item, { exact: true }).click();
}

const openPlan = (page: Page, name: string, text: string) =>
  page
    .locator('#plan-file')
    .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

test('the sample, coming late, does not take the place of a model opened', async ({ page }) => {
  let go = () => {};
  const gate = new Promise<void>((resolve) => {
    go = resolve;
  });
  await page.route('**/sample/**', async (route) => {
    await gate;
    await route.continue();
  });
  const app = new Planner(page);
  await page.goto('./');
  await expect(page.locator('#progress-title')).toHaveText('正在导入 marble_bust.glb');
  await expect(app.progress).toBeVisible();
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  const answered = page.waitForResponse('**/sample/plan.bin');
  go();
  await (await answered).finished();
  await page.waitForTimeout(1000);
  await expect(app.tree).toContainText('part.glb');
  await expect(app.progress).toBeHidden();
  app.expectQuiet();
});

test('a sample that does not come at first is asked for again', async ({ page }) => {
  let asked = 0;
  await page.route('**/sample/plan.json', (route) =>
    ++asked < 3 ? route.abort() : route.continue(),
  );
  const app = new Planner(page);
  await app.open();
  expect(asked).toBe(3);
  app.expectQuiet(/ERR_FAILED|Failed to load|NS_ERROR/);
});

test('a plan and its report are saved as the command line writes them, and opened again', async ({
  page,
}) => {
  const app = new Planner(page);
  await openPart(app);
  await app.field('views').fill('6');
  await app.start.click();
  await app.planned();
  const covered = (await app.big.textContent()) as string;
  const args = toArguments({ ...INITIAL, ...SMALL, views: 6 }, 1);
  const written = await onCommandLine(['plan', 'part.glb', ...args]);
  for (const item of ['保存方案', '导出报告']) {
    const [file] = await Promise.all([page.waitForEvent('download'), choose(page, '文件', item)]);
    for (const [name, text] of await contents(file)) expect(text, name).toBe(written.get(name));
  }

  // Opened after other things were asked for: the form, the cameras and the result are back.
  const plan = written.get('part.vcp.json') as string;
  await app.field('views').fill('3');
  await app.start.click();
  await app.planned();
  await expect(page.locator('#table tbody tr')).toHaveCount(3);
  await openPlan(page, 'part.vcp.json', plan);
  await app.planned();
  await expect(page.locator('#table tbody tr')).toHaveCount(6);
  await expect(app.big).toHaveText(covered);
  await expect(app.field('views')).toHaveValue('6');
  await expect(app.note).toBeHidden();
  await expect(app.tip).toHaveText('下一步：导出相机参数，或批量渲染 6 个视图');
  const [again] = await Promise.all([
    page.waitForEvent('download'),
    choose(page, '文件', '保存方案'),
  ]);
  expect((await contents(again)).get('part.vcp.json')).toBe(plan);

  // One that does not say what its cameras cover is evaluated anew.
  const old = JSON.parse(plan);
  old.result.coverage.exterior.coverage -= 0.1;
  await openPlan(page, 'old.vcp.json', JSON.stringify(old));
  await app.planned();
  await expect(app.note).toContainText('覆盖率与文件中记录的不同，已按现有相机重新评估');
  await expect(app.big).toHaveText(covered);

  // One that asks for a colouring there once was is shown in the only one there is.
  const legend = page.locator('#legend .missed i');
  const orange = await legend.evaluate((bar) => getComputedStyle(bar).backgroundImage);
  const other = JSON.parse(plan);
  other.settings.scheme = 'sand-blue';
  await openPlan(page, 'other.vcp.json', JSON.stringify(other));
  await app.planned();
  await expect(app.big).toHaveText(covered);
  await expect(app.note).toBeHidden();
  expect(await legend.evaluate((bar) => getComputedStyle(bar).backgroundImage)).toBe(orange);
  app.expectQuiet();
});

test('a plan of another model, and files that are no plan', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const args = toArguments({ ...INITIAL, ...SMALL, views: 3 }, 1);
  const written = await onCommandLine(['plan', 'part.glb', ...args]);
  const plan = written.get('part.vcp.json') as string;
  await openPlan(page, 'part.vcp.json', plan);
  await expect(app.note).toContainText('方案对应的模型是 part.glb，先导入该模型，再打开方案');
  const refused = async (text: string, says: string) => {
    await openPlan(page, 'wrong.json', text);
    await expect(app.note).toContainText(`打开方案失败：wrong.json：${says}`);
  };
  await refused('{', '不是合法的 JSON');
  await refused('{}', '不是本工具保存的方案');
  await expect(app.big).toHaveText('88.7%');
  // The two together.
  await app.import(
    { name: 'part.glb', bytes: hole },
    { name: 'part.vcp.json', bytes: new TextEncoder().encode(plan) },
  );
  await expect(page.locator('#table tbody tr')).toHaveCount(3, { timeout: 90_000 });
  await expect(app.tree).toContainText('part.glb');
  // Damaged by hand.
  const damaged = JSON.parse(plan);
  damaged.cameras[1].target = damaged.cameras[1].position;
  await refused(JSON.stringify(damaged), '第 2 个相机: position 和 target 重合');
  await refused(JSON.stringify({ ...damaged, cameras: [] }), '方案中没有相机');
  app.expectQuiet();
});

test('the axis that is up: by the format, and turned in the view', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const axis = (name: string) => page.locator('#up').getByRole('radio', { name });
  await expect(axis('Y')).toBeChecked();
  await app.import({ name: 'plate.stl', bytes: toStlBinary(box(2)) });
  await expect(app.tree).toContainText('plate.stl');
  await expect(axis('Z')).toBeChecked();
  // The model turns: which limits the cameras keep to turns with it.
  await page.locator('#up label', { hasText: 'Y' }).click();
  await expect(axis('Y')).toBeChecked();
  await app.start.click();
  await app.planned();
  expect(await app.outcome()).toMatchObject({ conventions: { up_axis: 'y' } });
  await app.row(1).click();
  await page.locator('#tab-camera').click();
  await expect(page.locator('#up')).toBeHidden();
  app.expectQuiet();
});

test('a model that shows its back is turned over', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const inwards = { name: 'shell.glb', bytes: toGlb(turned(icosphere(3))) };
  const dialog = page.getByRole('dialog', { name: '法线朝内' });
  await app.import(inwards);
  await dialog.getByRole('button', { name: '保持不变' }).click();
  await expect(app.tree).toContainText('法线整体朝内，外表面不会计入');
  await choose(page, '工具', '翻转法线');
  await expect(app.tree).toContainText('法线已翻转');
  await expect(app.tree).not.toContainText('法线整体朝内');
  await app.import(inwards);
  await dialog.getByRole('button', { name: '翻转法线' }).click();
  await expect(app.tree).toContainText('法线已翻转');
  await app.start.click();
  await app.planned();
  await expect(app.big).toHaveText(/^9\d\.\d%$/);
  app.expectQuiet();
});

test('pictures missing from a glTF are told of when it is imported', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const images = [{ uri: 'wood%20grain.png' }, { uri: 'data:image/png;base64,AA==' }];
  await app.import({ name: 'crate.glb', bytes: toGlb(box(1), { images }) });
  await expect(app.tree).toContainText('缺少贴图 wood grain.png，应与模型文件一起导入');
  app.expectQuiet();
});

test('the command line is copied, and the page says so', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await page.evaluate(() => {
    const writeText = async (text: string) => Object.assign(window, { copied: text });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } });
  });
  await choose(page, '工具', '复制为命令行');
  await expect(app.tip).toHaveText('命令行已复制到剪贴板');
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(copied).toContain('node src/cli/main.ts plan marble_bust.glb --views 12');
  await expect(app.tip).toContainText('下一步', { timeout: 8000 });
  await app.field('views').fill('0');
  await page.locator('#menubar').getByRole('menuitem', { name: '工具' }).click();
  await expect(page.getByRole('menuitem', { name: '复制为命令行' })).toBeDisabled();
  app.expectQuiet();
});
