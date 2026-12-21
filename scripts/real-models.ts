/**
 * Runs the command line over a folder of models, one run at a time at low priority, and writes
 * a table of times and coverage. For measuring on models too large to keep in the repository.
 *
 *   node scripts/real-models.ts <folder of models> <folder for output> [set ...]
 *
 * Sets: `defaults` (12 views, every model), `free` (the same with the free preset), `deep` (24
 * views, around the model and free), `reasons` (limited elevation and incidence, 8 and 24 views),
 * `incidence` (6 and 12 views under four incidence limits). All of them when none is named.
 * A set can be kept to some models, by parts of their names: `reasons:Engine,Helmet`.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join, resolve } from 'node:path';
import type { Document } from '../src/app/document.ts';
import { run } from '../src/cli/run.ts';
import { FORMATS } from '../src/io/model.ts';

const [modelFolder, outFolder, ...sets] = process.argv.slice(2);
if (!modelFolder || !outFolder) {
  process.stderr.write('usage: node scripts/real-models.ts <models> <output> [set ...]\n');
  process.exit(2);
}
setPriority(constants.priority.PRIORITY_LOW);
mkdirSync(outFolder, { recursive: true });

const models = readdirSync(modelFolder)
  .filter((name) => (FORMATS as string[]).includes(name.split('.').pop()?.toLowerCase() ?? ''))
  .sort();
const table = join(outFolder, 'results.md');
const percent = (share: number) => (share * 100).toFixed(2);

/** One run; its row is appended at once, so that a run cut short loses nothing before it. */
async function measure(label: string, model: string, options: string[]): Promise<void> {
  const name = `${model.replace(/\.[^.]+$/, '')}.${label}`;
  const output = join(outFolder, `${name}.vcp.json`);
  if (existsSync(output)) return;
  const stages: string[] = [];
  const started = performance.now();
  const status = await run(
    [
      'plan',
      resolve(modelFolder, model),
      ...options,
      '--threads',
      '3',
      '--output',
      output,
      '--report',
      join(outFolder, `${name}.vcp.md`),
    ],
    {
      stdout: () => {},
      stderr: (text) => stages.push(text.trim()),
      cwd: process.cwd(),
      language: 'zh',
    },
  );
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  if (status !== 0) {
    appendFileSync(table, `| ${model} | ${label} | failed: ${stages.at(-1)} |\n`);
    return;
  }
  const doc: Document = JSON.parse(readFileSync(output, 'utf8'));
  const { coverage, missed, views } = doc.result;
  const cells = [
    model,
    label,
    doc.model.inspection.triangles,
    views,
    seconds,
    percent(coverage.all.coverage),
    percent(coverage.exterior.coverage),
    percent(coverage.reachable.coverage),
    percent(coverage.exterior.area / coverage.all.area),
    percent(coverage.reachable.area / coverage.all.area),
    ...Object.values(missed).map((reason) => percent(reason.share)),
    doc.baselines.map((b) => `${b.layout} ${percent(b.coverage)}`).join(', '),
    doc.result.selection ? percent(doc.result.selection.coverage) : '',
    doc.result.aimed_at_surface
      ? `${doc.cameras.filter((c) => c.aimed_at_surface).length} of ${doc.result.aimed_at_surface.cameras}`
      : '',
    stages.join('; '),
  ];
  appendFileSync(table, `| ${cells.join(' | ')} |\n`);
}

if (!existsSync(table)) {
  const head = [
    'model',
    'run',
    'triangles',
    'views',
    'seconds',
    'covered / all',
    'covered / exterior',
    'covered / reachable',
    'exterior / all',
    'reachable / all',
    'sealed',
    'no sight',
    'unresolved',
    'constraints',
    'budget',
    'not searched',
    'baselines (of exterior)',
    'estimate when choosing (of all)',
    'aimed at the surface (chosen of made)',
    'stages',
  ];
  appendFileSync(table, `| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |\n`);
}

/** The models a set is to run on; none when the set was not asked for. */
function modelsOf(set: string): string[] {
  if (sets.length === 0) return models;
  const asked = sets.find((entry) => entry.split(':')[0] === set);
  if (asked === undefined) return [];
  const parts = asked.split(':')[1]?.split(',');
  return parts ? models.filter((model) => parts.some((part) => model.includes(part))) : models;
}

for (const model of modelsOf('defaults')) await measure('views12', model, ['--views', '12']);
for (const model of modelsOf('free'))
  await measure('free-views12', model, ['--views', '12', '--preset', 'free']);
for (const model of modelsOf('deep')) {
  await measure('views24', model, ['--views', '24']);
  await measure('free-views24', model, ['--views', '24', '--preset', 'free']);
}
for (const model of modelsOf('reasons')) {
  for (const views of ['8', '24']) {
    const limits = ['--elevation', '-10:60', '--max-incidence', '75'];
    await measure(`limited-views${views}`, model, ['--views', views, ...limits]);
  }
}
for (const model of modelsOf('incidence')) {
  for (const limit of ['60', '70', '85', '90']) {
    for (const views of ['6', '12']) {
      const options = ['--views', views, '--max-incidence', limit, '--samples', '30000'];
      await measure(`incidence${limit}-views${views}`, model, options);
    }
  }
}
