/** Cameras from a file: how much they cover as they are, or keeping them and planning more. */

import { otherModel } from '../app/match.ts';
import { type Params, type Place, placeOf, typed } from '../app/params.ts';
import { limitsText } from '../app/text.ts';
import { t } from '../text/index.ts';
import { camerasOf, evaluate, setParams, startPlan } from './actions.ts';
import { showDialog } from './dialogs.ts';
import { h } from './dom.ts';
import { readTexts } from './read-files.ts';
import { type Given, get, set } from './store.ts';

/** How many cameras more are offered to begin with. */
const MORE = 4;

/** The file chosen last, for another look at it. */
let last: Given | null = null;

/** @param dropped files that were not chosen here */
export function showEvaluate(dropped?: File[]): void {
  const { params } = get();
  const words = t.dialogs;
  const byCoverage = params.goal === 'coverage';
  const file = h('input', {
    type: 'file',
    id: 'd-file',
    accept: '.json,.txt',
    multiple: true,
    hidden: true,
  });
  const choose = h('button', { type: 'button', class: 'btn' }, words.choose);
  const name = h('span', { class: 'file' });
  const remarks = h('p', { class: 'hint warn', hidden: true });
  const limits = h('p', { class: 'hint', hidden: true });
  const problem = h('p', { class: 'field-error', role: 'alert', hidden: true });
  const [only, keep] = ['only', 'keep'].map((value) =>
    h('input', { type: 'radio', name: 'given', value, id: `d-${value}` }),
  );
  only.checked = true;
  const views = h('input', { inputmode: 'numeric', 'aria-label': words.total });

  const say = (text: string): false => {
    problem.textContent = text;
    problem.hidden = text === '';
    return false;
  };
  const start = () => {
    if (!last) return false;
    const { place } = last;
    if (only.checked) {
      if (place) setParams(place);
      return void evaluate(last);
    }
    if (!byCoverage) {
      const total = Number(views.value);
      const least = last.count + 1;
      if (!Number.isInteger(total) || total < least || total > 1000)
        return say(words.totalWrong(least));
      setParams({ views: total });
    }
    if (place) setParams(place);
    set({ given: last });
    return void startPlan();
  };
  const { go } = showDialog(
    t.commands.evaluate,
    [
      h(
        'div',
        { class: 'g' },
        h('span', {}, words.camerasFile),
        h('div', { class: 'pick' }, choose, name),
      ),
      h('p', { class: 'hint' }, words.camerasFiles),
      remarks,
      limits,
      h('div', { class: 'rd' }, only, h('label', { for: 'd-only' }, words.onlyEvaluate)),
      h(
        'div',
        { class: 'rd' },
        keep,
        h(
          'label',
          { for: 'd-keep' },
          byCoverage ? words.keepTarget(params.coverage) : words.keepTotal,
        ),
        !byCoverage && h('span', { class: 'in n4' }, views),
      ),
      problem,
      file,
    ],
    { label: words.begin, run: start },
  );
  const show = () => {
    name.textContent = last ? t.tree.file(last.name, last.count) : words.noFile;
    (go as HTMLButtonElement).disabled = last === null;
    const about = last ? remarksOn(last) : [];
    remarks.textContent = t.clauses(about);
    remarks.hidden = about.length === 0;
    const place = last?.place;
    limits.hidden = !place || samePlace(place, params);
    if (place)
      limits.textContent = words.place(
        place.preset === 'free'
          ? words[place.cavities ? 'placeCavities' : 'placeAnywhere']
          : limitsText(typed({ ...params, ...place })),
      );
    if (last) views.value = String(params.views > last.count ? params.views : last.count + MORE);
  };
  const take = async (chosen: File[]) => {
    try {
      last = await readGiven(chosen);
      say('');
    } catch (error) {
      say(t.problems.about(t.list(chosen.map(({ name }) => name)), (error as Error).message));
    }
    show();
  };
  choose.addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const chosen = [...(file.files ?? [])];
    // Emptied, so that the same file can be chosen again.
    file.value = '';
    if (chosen.length > 0) take(chosen);
  });
  views.addEventListener('focus', () => {
    keep.checked = true;
  });
  show();
  if (dropped) take(dropped);
}

const samePlace = (place: Place, params: Params) =>
  Object.entries(place).every(
    ([key, value]) => JSON.stringify(params[key as keyof Place]) === JSON.stringify(value),
  );

/** @throws with what is wrong with the files, ready to show */
async function readGiven(chosen: File[]): Promise<Given> {
  const files = await readTexts(chosen);
  const { cameras } = read(files);
  let place: Place | null = null;
  if (files.length === 1 && /\.json$/i.test(files[0].name))
    place = placeOf(JSON.parse(files[0].text));
  // Either file of a COLMAP model does for both on the command line.
  const [{ name }] = files.length > 1 ? files.filter((file) => /images/i.test(file.name)) : files;
  return { name, files, count: cameras.length, place };
}

const read = (files: Given['files']) => {
  const { params, model } = get();
  return camerasOf(files, params, model?.info.center ?? [0, 0, 0]);
};

/** What to know of the cameras before they are used. */
function remarksOn({ files }: Given): string[] {
  const { model } = get();
  const found = read(files);
  const other = model && otherModel(found, model.info);
  return [...(other ? [other] : []), ...found.remarks];
}
