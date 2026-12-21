/** Exporting the cameras of the plan, in the formats the command line has. */

import { toRequest } from '../app/params.ts';
import { renderReport } from '../app/report.ts';
import { EXPORTERS, type ExportInput, exportProblem, viewNames } from '../export/index.ts';
import { Said, t } from '../text/index.ts';
import { showDialog } from './dialogs.ts';
import { h } from './dom.ts';
import { download } from './download.ts';
import { get, set } from './store.ts';
import { recall, remember } from './stored.ts';

const LAST = 'vcp-export';

export function showExport(): void {
  const input = exportInput();
  if (!input) return;
  const words = t.dialogs;
  const list = h(
    'select',
    { class: 'in', id: 'd-format' },
    ...EXPORTERS.map(({ id }) => h('option', { value: id }, t.formats[id])),
  );
  const last = recall(LAST);
  if (EXPORTERS.some(({ id }) => id === last)) list.value = last as string;
  const name = h('output', { for: 'd-format' });
  const problem = h('p', { class: 'field-error', role: 'alert' });
  const chosen = () => EXPORTERS.find(({ id }) => id === list.value) ?? EXPORTERS[0];
  const { go } = showDialog(
    t.commands.export,
    [
      h(
        'div',
        { class: 'g' },
        h('label', { for: 'd-format' }, words.format),
        list,
        h('span', {}, words.file),
        name,
        h('span', {}, words.cameras),
        h('span', {}, words.exported(input.views.length, input.width, input.height)),
      ),
      problem,
    ],
    {
      label: words.export,
      run: () => {
        const { id, points } = chosen();
        remember(LAST, id);
        (points ? withPoints(input) : Promise.resolve(input))
          .then((whole) => save(exported(id, whole)))
          .catch((error) => {
            const why = error instanceof Said ? error.say : () => String(error);
            set({ problem: () => t.problems.export(why()) });
          });
      },
    },
  );
  const check = () => {
    const wrong = exportProblem(chosen(), input);
    problem.textContent = wrong ?? '';
    problem.hidden = wrong === null;
    (go as HTMLButtonElement).disabled = wrong !== null;
    name.textContent = wrong ? '' : exported(chosen().id, input).name;
  };
  list.addEventListener('change', check);
  check();
}

/** What the exporters are given for the plan on the page: the same as on the command line. */
export function exportInput(): ExportInput | null {
  const { model, planned } = get();
  if (!model || !planned || planned.outcome.views.length === 0) return null;
  const { outcome, params } = planned;
  const { center, radius } = outcome.document.model;
  const names = viewNames(outcome.views.length);
  return {
    views: outcome.views.map((camera, i) => ({ name: names[i], camera })),
    width: params.resolution[0],
    height: params.resolution[1],
    format: model.info.format,
    up: params.upAxis,
    sphere: { center: [center[0], center[1], center[2]], radius },
  };
}

async function withPoints(input: ExportInput): Promise<ExportInput> {
  const { model, planned } = get();
  if (!model || !planned) return input;
  const request = toRequest(planned.params, model.info.radius);
  const cameras = input.views.map(({ camera }) => camera);
  return { ...input, points: await model.worker.cloud(request, cameras) };
}

/** The plan as the command line writes it. */
export function savePlan(): void {
  const { document } = get().rest;
  if (document)
    download(`${stem()}.vcp.json`, new Blob([`${JSON.stringify(document, null, 2)}\n`]));
}

export function saveReport(): void {
  const { document } = get().rest;
  if (document) download(`${stem()}.vcp.md`, new Blob([renderReport(document)]));
}

/** The name of the open model's file, without its extension. */
export function stem(): string {
  return (get().model?.info.file ?? 'model').replace(/\.[^.]+$/, '');
}

interface Exported {
  name: string;
  files: { path: string; text: string }[];
}

/** One file goes by its own name, several into an archive with their folders. */
function exported(id: string, input: ExportInput): Exported {
  const files = EXPORTERS.find((exporter) => exporter.id === id)?.write(input) ?? [];
  return { name: files.length === 1 ? files[0].path : `${stem()}-${id}.zip`, files };
}

async function save({ name, files }: Exported): Promise<void> {
  if (files.length === 1) return download(name, new Blob([files[0].text]));
  const { downloadZip } = await import('client-zip');
  const inputs = files.map(({ path, text }) => ({ name: path, input: text }));
  download(name, await downloadZip(inputs).blob());
}
