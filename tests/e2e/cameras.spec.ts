/** What is done with cameras: looking through them, exporting them, evaluating those of a file. */
import { expect, test } from '@playwright/test';
import { INITIAL, toArguments } from '../../src/app/params.ts';
import { EXPORTERS } from '../../src/export/index.ts';
import { Planner } from './page.ts';
import { contents, onCommandLine, openPart, SMALL } from './part.ts';

test('the view through the selected camera, and back', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const tab = page.locator('#tab-camera');
  await expect(tab).toHaveText('相机视图');
  await expect(tab).toBeDisabled();
  await app.row(2).click();
  await expect(tab).toHaveText('相机 2 视图');
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#keys')).toContainText('1024 × 1024 像素　视场角 40°');
  await page.keyboard.press('ArrowDown');
  await expect(tab).toHaveText('相机 3 视图');
  await expect(app.row(3)).toHaveAttribute('aria-selected', 'true');
  // A click in the picture picks no camera.
  await page.locator('#canvas canvas').click();
  await expect(tab).toHaveText('相机 3 视图');
  await page.keyboard.press('ArrowDown');
  await expect(tab).toHaveText('相机 4 视图');
  await page.keyboard.press('ArrowUp');
  await expect(tab).toHaveText('相机 3 视图');
  await page.keyboard.press('Escape');
  await expect(tab).toBeDisabled();
  await expect(page.locator('#tab-model')).toHaveAttribute('aria-selected', 'true');
  await app.tree.locator('[data-camera="4"]').dblclick();
  await expect(tab).toHaveText('相机 5 视图');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  // What is marked on the model is looked at from around it.
  await app.cause('超出俯仰角范围').locator('.name').click();
  await expect(page.locator('#tab-model')).toHaveAttribute('aria-selected', 'true');
  app.expectQuiet();
});

test('every format comes out as the command line writes it, to the byte', async ({ page }) => {
  const app = new Planner(page);
  await openPart(app);
  await app.start.click();
  await app.planned();
  const ids = EXPORTERS.map(({ id }) => id);
  const written = await onCommandLine([
    'plan',
    'part.glb',
    ...toArguments({ ...INITIAL, ...SMALL }, 1),
    '--export',
    ids.join(','),
    '--export-dir',
    'out',
  ]);
  const dialog = page.getByRole('dialog', { name: '导出相机参数' });
  const seen = new Set<string>();
  for (const id of ids) {
    await page.locator('#next').getByRole('button', { name: '导出相机参数' }).click();
    await dialog.getByLabel('格式').selectOption(id);
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: '导出' }).click(),
    ]);
    await expect(dialog).toBeHidden();
    const files = await contents(file);
    expect(files.size).toBeGreaterThan(0);
    for (const [path, text] of files) {
      expect(text, `${id}: ${path}`).toBe(written.get(`out/${path}`));
      seen.add(`out/${path}`);
    }
  }
  expect([...seen].sort()).toEqual([...written.keys()].filter((p) => p.startsWith('out/')).sort());
  // The format used last is the one offered.
  await page.locator('#toolbar').getByRole('button', { name: '导出相机参数' }).click();
  await expect(dialog.getByLabel('格式')).toHaveValue(ids.at(-1) as string);
  await dialog.getByRole('button', { name: '取消' }).click();
  app.expectQuiet();
});

test('cameras of a file: evaluated, kept and added to, and let go', async ({ page }) => {
  const app = new Planner(page);
  await openPart(app);
  // Five cameras, as the command line plans and exports them.
  const options = toArguments({ ...INITIAL, ...SMALL, views: 5 }, 1);
  const first = await onCommandLine(['plan', 'part.glb', ...options, '--export', 'json']);
  const cameras = first.get('part.vcp/cameras.json') as string;

  const dialog = page.getByRole('dialog', { name: '评估现有相机' });
  const open = () => page.locator('#toolbar').getByRole('button', { name: '评估现有相机' }).click();
  const choose = (name: string, text: string) =>
    dialog
      .locator('input[type="file"]')
      .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
  await open();
  await expect(dialog.getByRole('button', { name: '开始' })).toBeDisabled();
  for (const [text, says] of [
    ['{', '不是合法的 JSON'],
    ['{}', '没有 cameras 数组'],
    ['[{"position":[0,0,3]}]', '第 1 个相机: target 应为三个数'],
  ]) {
    await choose('wrong.json', text);
    await expect(dialog.getByRole('alert')).toHaveText(`wrong.json：${says}`);
    await expect(dialog.getByRole('button', { name: '开始' })).toBeDisabled();
  }
  const note = dialog.getByText('与当前模型的大小或位置不同');
  const elsewhere = { ...JSON.parse(cameras), model: { center: [0, 9, 0], radius: 1 } };
  await choose('other.json', JSON.stringify(elsewhere));
  await expect(note).toBeVisible();
  // It covers nothing: what is under it can still be clicked.
  await dialog.getByLabel('保留并补拍').check();
  await dialog.getByLabel('仅评估覆盖率').check();
  await choose('cameras.json', cameras);
  await expect(dialog).toContainText('cameras.json，5 台');
  await expect(note).toBeHidden();
  await dialog.getByRole('button', { name: '开始' }).click();
  await app.planned();
  await expect(page.locator('#table tbody tr')).toHaveCount(5);
  await expect(page.locator('#result')).toContainText(/重新规划 \d+ 台相机可达到/);
  const rest = options.filter((option, i) =>
    [option, options[i - 1]].every((name) => name !== '--views' && option !== '--exact'),
  );
  const inputs = { 'cameras.json': cameras };
  const scored = await onCommandLine(
    ['evaluate', 'part.glb', '--cameras', 'cameras.json', ...rest],
    inputs,
  );
  expect(JSON.parse(JSON.stringify(await app.outcome()))).toEqual(
    JSON.parse(scored.get('part.vcp.json') as string),
  );

  await open();
  await dialog.getByLabel('相机总数', { exact: true }).fill('5');
  await dialog.getByRole('button', { name: '开始' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('相机总数应为 6 到 1,000 之间的整数');
  await dialog.getByLabel('相机总数', { exact: true }).fill('8');
  await dialog.getByRole('button', { name: '开始' }).click();
  await app.planned();
  await expect(app.field('views')).toHaveValue('8');
  await expect(page.locator('#table tbody tr')).toHaveCount(8);
  await expect(app.row(5)).toContainText('5（已有）');
  await expect(app.row(6)).not.toContainText('已有');
  const added = await onCommandLine(
    ['plan', 'part.glb', '--cameras', 'cameras.json', '--views', '8', '--exact', ...rest],
    inputs,
  );
  expect(JSON.parse(JSON.stringify(await app.outcome()))).toEqual(
    JSON.parse(added.get('part.vcp.json') as string),
  );

  await expect(app.tree).toContainText('已有相机cameras.json，5 台');
  await expect(app.tree.getByRole('button', { name: '移除' })).toBeInViewport({ ratio: 1 });
  await app.tree.getByRole('button', { name: '移除' }).click();
  await expect(app.tree).not.toContainText('已有相机');
  await app.start.click();
  await app.planned();
  await expect(page.locator('#table')).not.toContainText('已有');
  app.expectQuiet();
});
