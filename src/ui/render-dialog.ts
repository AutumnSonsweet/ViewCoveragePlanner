/** Rendering a picture from every camera of the plan, into one archive. */
import type { Object3D } from 'three';
import { missingText } from '../app/text.ts';
import type { ExportInput } from '../export/index.ts';
import { Said, t } from '../text/index.ts';
import { page } from './commands.ts';
import { showDialog } from './dialogs.ts';
import { h } from './dom.ts';
import { download } from './download.ts';
import { exportInput, stem } from './export-dialog.ts';
import { type Busy, get, set } from './store.ts';
import { recall, remember } from './stored.ts';

const LAST = 'vcp-render';
/** A material that lets light through is drawn with it; the other two are as in the view. */
export type Shading = 'material' | 'plain' | 'coverage';
const SHADINGS: Shading[] = ['material', 'plain', 'coverage'];

interface Settings {
  shading: Shading;
  /** `null`: transparent. */
  background: string | null;
}

export function showRender(): void {
  const input = exportInput();
  if (!input) return;
  const words = t.dialogs;
  const last = lastSettings();
  const textured = input.format === 'glb' || input.format === 'gltf';
  const list = h(
    'select',
    { class: 'in', id: 'd-shading' },
    ...SHADINGS.filter((id) => textured || id !== 'material').map((id) =>
      h('option', { value: id }, words.shadings[id]),
    ),
  );
  if (last.shading !== 'material' || textured) list.value = last.shading;
  const [clear, solid] = ['clear', 'solid'].map((value) =>
    h('input', { type: 'radio', name: 'ground', value, id: `d-${value}` }),
  );
  const colour = h('input', { type: 'color', value: last.background ?? '#ffffff' });
  colour.setAttribute('aria-label', words.backgroundColour);
  (last.background === null ? clear : solid).checked = true;
  colour.addEventListener('input', () => {
    solid.checked = true;
  });
  const { views, width, height } = input;
  const name = `${stem()}-images.zip`;
  showDialog(
    t.commands.render,
    [
      h(
        'div',
        { class: 'g' },
        h('label', { for: 'd-shading' }, words.shading),
        list,
        h('span', {}, words.background),
        h(
          'div',
          { class: 'pick' },
          clear,
          h('label', { for: 'd-clear' }, words.clear),
          solid,
          h('label', { for: 'd-solid' }, words.solid),
          colour,
        ),
        h('span', {}, words.images),
        h('span', {}, words.rendered(views.length, width, height)),
        h('span', {}, words.file),
        h('span', { class: 'file' }, name),
      ),
      h('p', { class: 'hint' }, words.renderedSize),
    ],
    {
      label: words.render,
      run: () => {
        const settings: Settings = {
          shading: list.value as Shading,
          background: clear.checked ? null : colour.value,
        };
        remember(LAST, JSON.stringify(settings));
        render(input, settings, name);
      },
    },
  );
}

function lastSettings(): Settings {
  try {
    const { shading, background } = JSON.parse(recall(LAST) ?? '');
    if (SHADINGS.includes(shading))
      return { shading, background: typeof background === 'string' ? background : null };
  } catch {}
  return { shading: 'material', background: null };
}

async function render(input: ExportInput, settings: Settings, name: string): Promise<void> {
  const stop = new AbortController();
  const cancel = () => {
    stop.abort();
    if (get().busy === busy) set({ busy: null, step: null });
  };
  const busy: Busy = {
    kind: 'render',
    title: () => t.status.rendering,
    since: performance.now(),
    cancel,
  };
  const total = input.views.length;
  set({ busy, step: { step: 'rendering', done: 0, total }, problem: null });
  let problem: (() => string) | null = null;
  try {
    const { object, missing } = await objectFor(settings.shading);
    stop.signal.throwIfAborted();
    const [{ downloadZip }, { pictures }] = await Promise.all([
      import('client-zip'),
      import('./pictures.ts'),
    ]);
    const taken = pictures({
      object,
      lit: settings.shading === 'material',
      input,
      background: settings.background,
      signal: stop.signal,
      onProgress: (done) => {
        if (get().busy === busy) set({ step: { step: 'rendering', done, total } });
      },
    });
    const files = async function* () {
      for await (const { name, png } of taken) yield { name: `images/${name}`, input: png };
    };
    const archive = await downloadZip(files()).blob();
    stop.signal.throwIfAborted();
    download(name, archive);
    if (missing.length > 0) problem = () => t.problems.rendered(missingText(missing));
  } catch (error) {
    if (stop.signal.aborted) return;
    const plain = error instanceof Error ? error.message : String(error);
    const why = error instanceof Said ? error.say : () => plain;
    problem = () => t.problems.render(why());
  }
  if (get().busy === busy) set({ busy: null, step: null, problem });
}

async function objectFor(shading: Shading): Promise<{ object: Object3D; missing: string[] }> {
  const { model, planned } = get();
  if (!model || !planned) throw new Said(() => t.problems.noModelOpen);
  if (shading !== 'material')
    return {
      object: page.surface(shading === 'coverage'),
      missing: [],
    };
  const { loadMaterials } = await import('./materials.ts');
  try {
    return await loadMaterials(model.files, model.file);
  } catch (error) {
    const basis = /KTX2/.test(String(error));
    throw new Said(() => (basis ? t.problems.basis : t.problems.noMaterials));
  }
}
