/** A small part to plan for, on the page and on the command line. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { type Download, expect } from '@playwright/test';
import { run } from '../../src/cli/run.ts';
import { toGlb } from '../helpers/files.ts';
import { holeCylinder } from '../helpers/shapes.ts';
import { unzip } from '../helpers/zip.ts';
import type { Planner } from './page.ts';

export const hole = toGlb(holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 64, 8));
export const SMALL = { candidates: 200, samples: 4000, checkSamples: 8000 };

/** Opens the part and fills in small numbers, so that planning is quick. */
export async function openPart(app: Planner): Promise<void> {
  await app.open();
  await app.import({ name: 'part.glb', bytes: hole });
  await expect(app.tree).toContainText('part.glb');
  await app.page.locator('#more-fold').click();
  for (const [name, value] of Object.entries(SMALL)) await app.field(name).fill(String(value));
}

/** The command line's files for the part, by path. */
export async function onCommandLine(
  args: string[],
  inputs: Record<string, string | Uint8Array> = {},
): Promise<Map<string, string>> {
  const folder = mkdtempSync(join(tmpdir(), 'vcp-e2e-'));
  for (const [name, content] of Object.entries({ 'part.glb': hole, ...inputs }))
    writeFileSync(join(folder, name), content);
  const status = await run(args, {
    stdout: () => {},
    stderr: () => {},
    cwd: folder,
    language: 'zh',
  });
  expect(status).toBe(0);
  const files = new Map<string, string>();
  for (const name of readdirSync(folder, { recursive: true }) as string[]) {
    const path = join(folder, name);
    if (statSync(path).isFile() && !(name in inputs) && name !== 'part.glb')
      files.set(relative(folder, path).split(sep).join('/'), readFileSync(path, 'utf8'));
  }
  rmSync(folder, { recursive: true, force: true });
  return files;
}

export async function contents(download: Download): Promise<Map<string, string>> {
  const bytes = readFileSync(await download.path());
  const name = download.suggestedFilename();
  if (!name.endsWith('.zip')) return new Map([[name, bytes.toString('utf8')]]);
  return new Map([...unzip(bytes)].map(([path, data]) => [path, data.toString('utf8')]));
}
