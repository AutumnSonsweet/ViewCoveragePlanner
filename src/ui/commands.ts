/**
 * Every command of the page: when it can be used and what it does; `text/` has what it is called.
 * The menus, the toolbar and the buttons marked `data-command` are all drawn from here.
 */
import type { Mesh } from 'three';
import { INITIAL } from '../app/params.ts';
import type { Camera } from '../core/camera.ts';
import { Said, t, type Words } from '../text/index.ts';
import {
  canPlan,
  commandLine,
  flipNormals,
  locate,
  openSample,
  select,
  setParams,
  startPlan,
  step,
  tell,
} from './actions.ts';
import { showAbout, showKeys } from './dialogs.ts';
import { showEvaluate } from './evaluate-dialog.ts';
import { savePlan, saveReport, showExport } from './export-dialog.ts';
import { showRender } from './render-dialog.ts';
import { get, type State, set } from './store.ts';

export interface Command {
  /** As shown in the menu; main.ts listens for the keys. */
  keys?: string;
  /** Left out: always. */
  enabled?: (state: Readonly<State>) => boolean;
  /** For those that are on or off. */
  checked?: (state: Readonly<State>) => boolean;
  run: () => void;
}

/** Filled in by the parts of the page that own what the commands act on. */
export const page = {
  pickFiles: () => {},
  pickPlan: () => {},
  resetView: () => {},
  lookFrom: (_azimuth: number, _elevation: number) => {},
  resetLayout: () => {},
  /** Unfolds the panel with this title, or all. */
  openPanels: (_id?: string) => {},
  /** The model as it is drawn; see `Viewport.surface`. */
  surface: (_coloured: boolean): Mesh => {
    throw new Said(() => t.status.noWebGlHere);
  },
  /** What a camera sees, as the view has it, and when the view was drawn last; see `Viewport`. */
  picture: (_camera: Camera, _width: number, _height: number): Promise<ImageData> =>
    Promise.reject(new Error('no WebGL 2')),
  drawnAt: () => 0,
  /** What the cameras see has changed. */
  renewShots: () => {},
};

const planned = (state: Readonly<State>) => state.planned !== null;
const opened = (state: Readonly<State>) => state.model !== null;
const whole = (state: Readonly<State>) => state.rest.document !== null;
const withCameras = (state: Readonly<State>) =>
  state.busy === null && (state.planned?.outcome.views.length ?? 0) > 0;

export const COMMANDS = {
  import: { keys: 'Ctrl+O', run: () => page.pickFiles() },
  sample: { run: () => void openSample() },
  openPlan: { run: () => page.pickPlan() },
  savePlan: { enabled: whole, run: savePlan },
  report: { enabled: whole, run: saveReport },
  export: { enabled: withCameras, run: showExport },
  previous: { keys: '↑', enabled: planned, run: () => step(-1) },
  next: { keys: '↓', enabled: planned, run: () => step(1) },
  deselect: {
    keys: 'Esc',
    enabled: (state) => state.selected !== null || state.located !== null,
    run: () => {
      select(null);
      locate(null);
    },
  },
  defaults: {
    run: () => setParams({ ...INITIAL, upAxis: get().params.upAxis }),
  },
  home: { keys: '0', enabled: opened, run: () => page.resetView() },
  front: { enabled: opened, run: () => page.lookFrom(0, 0) },
  back: { enabled: opened, run: () => page.lookFrom(180, 0) },
  left: { enabled: opened, run: () => page.lookFrom(-90, 0) },
  right: { enabled: opened, run: () => page.lookFrom(90, 0) },
  top: { enabled: opened, run: () => page.lookFrom(0, 89.9) },
  bottom: { enabled: opened, run: () => page.lookFrom(0, -89.9) },
  cameras: {
    checked: (state) => state.showCameras,
    run: () => set({ showCameras: !get().showCameras }),
  },
  coverage: {
    checked: (state) => state.showCoverage,
    run: () => set({ showCoverage: !get().showCoverage }),
  },
  grid: {
    checked: (state) => state.showGrid,
    run: () => set({ showGrid: !get().showGrid }),
  },
  start: { keys: 'Ctrl+Enter', enabled: canPlan, run: () => void startPlan() },
  cancel: {
    enabled: (state) => state.busy !== null,
    run: () => get().busy?.cancel(),
  },
  evaluate: { enabled: canPlan, run: () => showEvaluate() },
  render: { enabled: withCameras, run: showRender },
  commandLine: {
    enabled: (state) => opened(state) && Object.keys(state.errors).length === 0,
    run: () => {
      const text = commandLine();
      if (!text) return;
      navigator.clipboard.writeText(text).then(
        () => tell(() => t.status.copied),
        () => set({ problem: () => t.status.notCopied }),
      );
    },
  },
  flip: {
    enabled: (state) => opened(state) && state.busy === null,
    checked: (state) => state.model?.info.flipped_normals === true,
    run: () => void flipNormals(),
  },
  layout: {
    run: () => {
      page.resetLayout();
      page.openPanels();
    },
  },
  keys: { run: showKeys },
  about: { run: showAbout },
} satisfies Record<string, Command>;

export type CommandId = keyof typeof COMMANDS;

export function command(id: CommandId): Command {
  return COMMANDS[id];
}

/** Runs a command if it can be used now. */
export function runCommand(id: CommandId): void {
  const { enabled, run } = command(id);
  if (enabled?.(get()) ?? true) run();
}

/** `null` is a line between groups. */
export const MENUS: { id: keyof Words['menus']; items: (CommandId | null)[] }[] = [
  { id: 'file', items: ['import', 'openPlan', 'sample', null, 'savePlan', 'report', 'export'] },
  { id: 'edit', items: ['previous', 'next', 'deselect', null, 'defaults'] },
  {
    id: 'view',
    items: [
      'home',
      'front',
      'back',
      'left',
      'right',
      'top',
      'bottom',
      null,
      'cameras',
      'coverage',
      'grid',
    ],
  },
  { id: 'workflow', items: ['start', 'cancel', null, 'evaluate', 'render'] },
  { id: 'tools', items: ['flip', 'commandLine', null, 'layout'] },
  { id: 'help', items: ['keys', 'about'] },
];

export const TOOLBAR: (CommandId | null)[] = [
  'import',
  null,
  'start',
  'evaluate',
  null,
  'export',
  'render',
];

/** Drawn at 16 by 16, in lines. */
export const ICONS: Partial<Record<CommandId, string>> = {
  import: 'M2 13V4h4l1.5 2H14v7z',
  start: 'M5 3l8 5-8 5z',
  evaluate: 'M2 5h8v6H2zM10 7l4-2v6l-4-2',
  export: 'M8 2v8M5 7l3 3 3-3M3 13h10',
  render: 'M2 3h12v10H2zM4.500 7a1.500 1.500 0 1 0 3 0 1.500 1.500 0 1 0-3 0M2 12l4-3 3 2 2-2 3 3',
};
