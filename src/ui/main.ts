/** Puts the page together. */
import { findingsOf } from '../app/findings.ts';
import { toRequest } from '../app/params.ts';
import { t } from '../text/index.ts';
import { openSample, select } from './actions.ts';
import { page, runCommand } from './commands.ts';
import { askToFlip } from './dialogs.ts';
import { byId } from './dom.ts';
import { setUpForm } from './form.ts';
import { setUpIntake } from './intake.ts';
import { setUpLanguage } from './language.ts';
import { setUpLists } from './lists.ts';
import { setUpMenus } from './menus.ts';
import { setUpPanels } from './panels.ts';
import { setUpPhone } from './phone/phone.ts';
import { setUpResult } from './result.ts';
import { setUpShell } from './shell.ts';
import { setUpSplits } from './splits.ts';
import { get, on, set } from './store.ts';
import { paintLegend } from './surface.ts';
import { setUpTabs } from './tabs.ts';
import { Viewport } from './viewport.ts';

/** How long the parameters are left alone before work goes on ahead with them. */
const SETTLED_MS = 1000;

setUpLanguage();
setUpMenus();
setUpPanels();
setUpSplits();
setUpShell();
setUpIntake();
setUpForm();
setUpLists();
setUpResult();
setUpTabs();
setUpView();
setUpKeys();
setUpWarming();
setUpAsking();
setUpPhone();
openSample();

/**
 * After a model is opened, what its first plan takes is worked out ahead: while the page is
 * looked at and the parameters are left alone.
 */
function setUpWarming(): void {
  let timer = 0;
  /** Whether there is something left to do: the light, or what the first plan takes. */
  const left = ({ model, planned }: ReturnType<typeof get>) =>
    model !== null && (!model.light || (!planned && !model.worker.warmed));
  const pause = () => {
    clearTimeout(timer);
    if (left(get())) get().model?.worker.rest();
  };
  const goOn = (after: number) => {
    pause();
    timer = window.setTimeout(() => {
      const state = get();
      const { model, params, planned, busy } = state;
      if (document.hidden || !model || !left(state)) return;
      model.worker.warm(planned || busy ? null : toRequest(params, model.info.radius));
    }, after);
  };
  let worker: unknown;
  on(['model'], ({ model }) => {
    if (model?.worker === worker) return;
    worker = model?.worker;
    goOn(0);
  });
  on(['typed'], () => goOn(SETTLED_MS));
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : goOn(0)));
}

/** A model with its normals all inwards shows its back to every camera: asked about once. */
function setUpAsking(): void {
  let about: unknown;
  on(['model'], ({ model }) => {
    if (!model || model.files === about) return;
    about = model.files;
    if (model.info.inspection.inward_normals) askToFlip();
  });
}

function setUpView(): void {
  paintLegend(byId('legend'));
  let view: Viewport;
  try {
    view = new Viewport(byId('canvas'), select);
  } catch {
    // Everything but the picture works without it.
    byId('listed').hidden = true;
    set({
      problem: () => t.status.noWebGl,
      listed: 'list',
    });
    return;
  }
  page.surface = (coloured) => view.surface(coloured);
  page.picture = (camera, width, height) => view.picture(camera, width, height);
  page.drawnAt = () => view.drawnAt;
  view.onChange = () => page.renewShots();
  page.resetView = () => {
    set({ tab: 'model' });
    view.reset();
  };
  page.lookFrom = (azimuth, elevation) => {
    set({ tab: 'model' });
    view.lookFrom(azimuth, elevation);
  };

  let shown: ReturnType<typeof get>['model'] = null;
  on(['model'], ({ model, params }) => {
    if (!model) return;
    // Drawn anew, with or without its transparent parts, it is still the model the view is on.
    const same = shown?.worker === model.worker;
    const { display, cover, light } = model;
    if (display !== shown?.display) view.setModel(display, model.info, params.upAxis, same);
    if (cover && cover !== shown?.cover) view.setCover(cover);
    if (light && light !== shown?.light) view.setLight(light);
    shown = model;
  });
  let up = get().params.upAxis;
  on(['params'], ({ model, params }) => {
    if (params.upAxis === up) return;
    up = params.upAxis;
    if (model) view.setUp(up, model.info);
  });
  on(['planned', 'model', 'showCoverage'], ({ planned, showCoverage }) => {
    view.setColoured(
      planned !== null && showCoverage,
      (planned?.params.sides ?? 'front') === 'front',
    );
  });
  on(['planned', 'showCoverage', 'tab'], ({ planned, showCoverage, tab }) => {
    // Through a camera it would cover a corner of the picture.
    byId('legend').hidden = planned === null || !showCoverage || tab === 'camera';
  });
  on(['planned'], ({ planned }) => view.setCameras(planned?.outcome.document.cameras ?? []));
  on(['selected', 'planned'], ({ selected }) => view.select(selected));
  on(['tab', 'selected', 'planned'], ({ tab, selected, planned }) =>
    view.lookThrough(
      tab === 'camera' && selected !== null ? (planned?.outcome.views[selected] ?? null) : null,
    ),
  );
  on(['located', 'planned', 'rest'], ({ located, planned, rest: { causes } }) => {
    const places = located && causes ? causes[located] : undefined;
    if (!planned || !causes || !places) return view.mark(null);
    const { outer, inner } = findingsOf({ ...planned.outcome, causes }, planned.params);
    const finding = [...outer, ...inner].find(({ cause }) => cause === located);
    view.mark({
      places,
      colour: finding?.colour ?? '#000',
      spacing: Math.sqrt(planned.outcome.areaPerSample),
      // What no camera outside can see lies behind other surface, and shows through it.
      through: inner.some(({ cause }) => cause === located),
    });
  });
  on(['showCameras', 'showGrid'], ({ showCameras, showGrid }) =>
    view.show({ cameras: showCameras, grid: showGrid }),
  );
}

function setUpKeys(): void {
  addEventListener('keydown', (event) => {
    if (byId<HTMLDialogElement>('dialog').open) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const typing =
      event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
    if (ctrl && event.key.toLowerCase() === 'o') runCommand('import');
    else if (ctrl && event.key === 'Enter') runCommand('start');
    else if (event.key === 'Escape') runCommand(get().busy ? 'cancel' : 'deselect');
    else if (event.key === '0' && !ctrl && !event.altKey && !typing) runCommand('home');
    else return;
    event.preventDefault();
  });
}
