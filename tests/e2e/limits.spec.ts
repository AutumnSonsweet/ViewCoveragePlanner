/** Where the cameras may stand: free or within limits, the same whichever way it is said. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { run } from '../../src/cli/run.ts';
import { toGlb } from '../helpers/files.ts';
import { holeCylinder } from '../helpers/shapes.ts';
import { Planner } from './page.ts';

const hole = toGlb(holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 64, 8));
const SMALL = { candidates: 200, samples: 4000, checkSamples: 8000 };

async function onCommandLine(...options: string[]): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), 'vcp-e2e-'));
  try {
    writeFileSync(join(folder, 'part.glb'), hole);
    const quiet = { stdout: () => {}, stderr: () => {}, cwd: folder, language: 'zh' as const };
    expect(await run(['plan', 'part.glb', ...options], quiet)).toBe(0);
    return readFileSync(join(folder, 'part.vcp.json'), 'utf8');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const limited = (page: Page) => page.getByLabel('限制相机位置', { exact: true });
const limit = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const preset = (page: Page) => page.locator('#f-preset option:checked');
const now = (page: Page) => page.locator('#limits-now');

/** What the menu puts on the clipboard. */
async function copied(page: Page): Promise<string> {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text;
        },
      },
    });
  });
  await page.getByRole('menubar').getByRole('menuitem', { name: '工具' }).click();
  await page.getByRole('menuitem', { name: '复制为命令行' }).click();
  return (await page.locator('body').getAttribute('data-copied')) ?? '';
}

test('the form opens with four things to set, the rest folded away', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  const form = page.locator('#form');
  await expect(form.locator('select:visible, input:visible')).toHaveCount(5);
  await expect(form.locator('.hint:visible')).toHaveCount(0);
  await expect(limited(page)).toBeChecked();
  await expect(now(page)).toHaveText('俯仰角 −10° ~ 70°');

  // What is changed out of sight is told, and taken back at once; the rest stays as it is.
  await app.field('maxIncidence').fill('65');
  const more = page.locator('#more-fold');
  await more.click();
  await app.field('seed').fill('7');
  await page.getByLabel('可见性判据').selectOption({ label: '入镜且无遮挡' });
  await expect(app.field('maxIncidence')).toBeDisabled();
  await expect(app.field('maxIncidence')).toHaveAttribute('placeholder', '不限');
  await more.click();
  await expect(more).toHaveText('高级（已修改 2 项）');
  await page.getByRole('button', { name: '恢复默认', exact: true }).click();
  await expect(more).toHaveText('高级');
  await expect(app.field('maxIncidence')).toHaveValue('65');
  // Something wrong in there opens it.
  await more.click();
  await app.field('fov').fill('0');
  await expect(page.locator('#field-error')).toBeVisible();
  app.expectQuiet();
});

test('limits off: the free preset of the command line, to the last bit', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await page.locator('#more-fold').click();
  for (const [name, value] of Object.entries(SMALL)) await app.field(name).fill(String(value));

  await limited(page).uncheck();
  await expect(preset(page)).toHaveText('自由拍摄，12 台相机');
  await expect(page.locator('#limits')).toBeHidden();
  await expect(page.locator('#free-hint')).toContainText('离表面最远 3.07');
  await expect(page.locator('#f-frame-all')).toBeDisabled();
  await expect(page.locator('#f-frame-all')).not.toBeChecked();
  const line = await copied(page);
  expect(line).toContain('--views 12 --exact --preset free --max-incidence 70');
  expect(line).not.toMatch(/--(elevation|azimuth|distance|no-frame-all)/);

  await app.start.click();
  await app.planned();
  const free = await onCommandLine(
    ...['--views', '12', '--exact', '--preset', 'free', '--max-incidence', '70'],
    ...['--candidates', '200', '--samples', '4000', '--check-samples', '8000'],
  );
  expect(JSON.parse(JSON.stringify(await app.outcome()))).toEqual(JSON.parse(free));
  app.expectQuiet();
});

test('preset, ticks, command line and an old plan say the same', async ({ page }) => {
  const app = new Planner(page);
  await app.open();
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await page.locator('#more-fold').click();
  for (const [name, value] of Object.entries(SMALL)) await app.field(name).fill(String(value));
  await page.locator('#more-fold').click();

  await page.locator('#f-preset').selectOption({ label: '自由拍摄，24 台相机' });
  await expect(limited(page)).not.toBeChecked();
  await expect(app.field('views')).toHaveValue('24');
  await limited(page).check();
  await expect(preset(page)).toHaveText('绕物拍摄，24 台相机');
  await expect(app.field('elevation').first()).toHaveValue('−10');
  await page.locator('#f-preset').selectOption({ label: '转台拍摄，12 台相机' });
  await expect(limited(page)).toBeChecked();
  await expect(app.field('elevation').last()).toHaveValue('60');
  await limited(page).uncheck();
  await limited(page).check();
  await expect(preset(page)).toHaveText('转台拍摄，12 台相机');

  // One by one: what is not ticked is not limited.
  await limit(page, '俯仰角').uncheck();
  await expect(app.field('elevation').first()).toBeDisabled();
  await expect(preset(page)).toHaveText('自定义（转台拍摄）');
  expect(await copied(page)).toContain('--preset turntable --elevation -90:90 ');
  await limit(page, '方位角').check();
  await app.field('azimuth').first().fill('-45');
  await app.field('azimuth').last().fill('45');
  await limit(page, '拍摄距离').check();
  await expect(app.field('distance').first()).toHaveValue('3.07');
  await app.field('distance').last().fill('4');
  expect(await copied(page)).toMatch(/--elevation -90:90 --azimuth -45:45 --distance \S+:\S+ /);
  await page.locator('#limits-fold').click();
  await expect(now(page)).toHaveText('方位角、拍摄距离');
  await app.start.click();
  await app.planned();
  const stood = (await app.outcome()) as { settings: unknown };
  expect(stood.settings).toMatchObject({ azimuth: [-45, 45], elevation: [-90, 90] });

  // A plan from before brings its own.
  const old = await onCommandLine('--views', '4', '--preset', 'free', '--candidates', '200');
  const around = await onCommandLine('--views', '4', '--elevation', '5:50', '--candidates', '200');
  const dialog = page.getByRole('dialog', { name: '评估现有相机' });
  const evaluate = async (name: string, text: string, says: string) => {
    await page.locator('#toolbar').getByRole('button', { name: '评估现有相机' }).click();
    await dialog
      .locator('input[type="file"]')
      .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
    await expect(dialog).toContainText(`${name}，4 台`);
    await expect(dialog).toContainText(says);
    await dialog.getByRole('button', { name: '开始' }).click();
    await app.planned();
  };
  await evaluate('old.vcp.json', old, '“限制相机位置”将改为与该方案一致：不限制。');
  await expect(limited(page)).not.toBeChecked();
  await expect(page.locator('#result')).not.toContainText('超出相机位置约束');
  await evaluate('around.vcp.json', around, '一致：俯仰角 5° ~ 50°。');
  await expect(limited(page)).toBeChecked();
  await expect(now(page)).toHaveText('俯仰角 5° ~ 50°');
  await expect(preset(page)).toHaveText('自定义（绕物拍摄）');
  app.expectQuiet();
});
