/** The command line: what was asked for, checked, as one value. */
import { parseArgs } from 'node:util';
import {
  DEFAULTS,
  type PlanRequest,
  PRESET_ELEVATION,
  type Preset,
  toNumber,
} from '../app/request.ts';
import { DEG, type Lens } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import type { Denominator, Goal } from '../core/plan.ts';
import { FULL_AZIMUTH } from '../core/space.ts';
import { EXPORTERS, exporterOf } from '../export/index.ts';
import { LANGUAGES, type Language, speak, t } from '../text/index.ts';

export type Command = PlanRequest['command'];

export interface Request extends PlanRequest {
  /** Path of the model file. */
  model: string;
  /** Path of a file of cameras: kept and added to by `plan`, scored by `evaluate`. */
  cameras: string | null;
  /** Worker threads; `null` for the default. */
  threads: number | null;
  /** Whether the back of each triangle is to be its front. */
  flipNormals: boolean;
  /** Where the cameras and the report go; `null` for a name made from the model's. */
  output: string | null;
  report: string | null;
  /** Formats to export the cameras in, by id, and the folder for them (`null`: named after the model). */
  exports: string[];
  exportDir: string | null;
  /** The largest model file read, in bytes. */
  maxBytes: number;
  /** What is written on stderr as the run goes: lines for people, JSON lines, or nothing. */
  progress: 'text' | 'json' | 'none';
}

/** A mistake on the command line; the message is ready to print. */
export class UsageError extends Error {}

export const usage = () =>
  t.usage(
    EXPORTERS.map(({ id }) => `                           ${id.padEnd(8)} ${t.formats[id]}`).join(
      '\n',
    ),
  );

const OPTIONS = {
  views: { type: 'string' },
  exact: { type: 'boolean' },
  coverage: { type: 'string' },
  of: { type: 'string' },
  'max-views': { type: 'string' },
  'min-views': { type: 'string' },
  cameras: { type: 'string' },
  'no-compare': { type: 'boolean' },
  preset: { type: 'string' },
  azimuth: { type: 'string' },
  elevation: { type: 'string' },
  distance: { type: 'string' },
  'no-frame-all': { type: 'boolean' },
  'allow-cavities': { type: 'boolean' },
  'flip-normals': { type: 'boolean' },
  aim: { type: 'string' },
  up: { type: 'string' },
  fov: { type: 'string' },
  lens: { type: 'string' },
  sensor: { type: 'string' },
  ortho: { type: 'boolean' },
  resolution: { type: 'string' },
  'max-incidence': { type: 'string' },
  'min-density': { type: 'string' },
  sides: { type: 'string' },
  transparent: { type: 'string' },
  candidates: { type: 'string' },
  samples: { type: 'string' },
  'check-samples': { type: 'string' },
  seed: { type: 'string' },
  threads: { type: 'string' },
  'max-size': { type: 'string' },
  output: { type: 'string', short: 'o' },
  export: { type: 'string' },
  'export-dir': { type: 'string' },
  progress: { type: 'string' },
  report: { type: 'string' },
  quiet: { type: 'boolean', short: 'q' },
  lang: { type: 'string' },
  config: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const;

type OptionName = keyof typeof OPTIONS;
type Values = Partial<Record<OptionName, string | boolean>>;

const COMMANDS: Command[] = ['plan', 'evaluate', 'inspect'];
/** The options that mean something to `inspect`, which plans nothing. */
const INSPECT_OPTIONS = ['flip-normals', 'max-size', 'quiet', 'progress', 'lang', 'config'];
/** The limits the free preset leaves out. */
const FREE_UNLIMITED = ['azimuth', 'elevation', 'distance', 'no-frame-all'] as const;

const LANGUAGE_NAMES = Object.keys(LANGUAGES) as Language[];

/** The language asked for, before anything else is read: what is wrong with the rest is said in it. */
export function languageAsked(argv: string[]): Language | undefined {
  const at = argv.findLastIndex((argument) => /^--lang(=|$)/.test(argument));
  const name = at < 0 ? undefined : (argv[at].split('=')[1] ?? argv[at + 1]);
  return LANGUAGE_NAMES.find((language) => language === name);
}

/**
 * @param readConfig gives the parsed content of a `--config` file
 * @returns the request, or `'help'` when the usage was asked for
 * @throws UsageError
 */
export function parseCommandLine(
  argv: string[],
  readConfig: (path: string) => unknown,
): Request | 'help' {
  const { values: given, positionals } = parse(argv);
  if (given.help || argv.length === 0) return 'help';
  const values: Values = given.config
    ? { ...configValues(readConfig(String(given.config))), ...given }
    : given;
  const asked = LANGUAGE_NAMES.find((language) => language === values.lang);
  if (asked) speak(asked);
  const words = t.cli;

  const [command, model, ...rest] = positionals;
  if (!COMMANDS.includes(command as Command)) {
    throw new UsageError(command ? words.unknownCommand(command) : words.noCommand);
  }
  if (!model) throw new UsageError(words.noModel);
  if (rest.length > 0) throw new UsageError(words.tooMany(rest[0]));
  if (command === 'inspect') {
    const unused = Object.keys(values).find((name) => !INSPECT_OPTIONS.includes(name));
    if (unused) throw new UsageError(words.notForInspect(unused));
  }

  const text = (name: OptionName) => {
    const value = values[name];
    return value === undefined ? undefined : String(value);
  };
  const flag = (name: OptionName) => {
    const value = values[name];
    if (value !== undefined && typeof value !== 'boolean' && value !== 'true' && value !== 'false')
      throw new UsageError(words.noValue(name));
    return value === true || value === 'true';
  };
  /** A number within [min, max]; `whole`: an integer. */
  const number = (name: OptionName, fallback: number, min: number, max: number, whole = false) => {
    const value = text(name);
    if (value === undefined) return fallback;
    const n = toNumber(value);
    if (!(n >= min && n <= max) || (whole && !Number.isInteger(n))) {
      const given = `${name} ${value}`;
      throw new UsageError(
        max >= 1e9
          ? words.atLeast(given, min)
          : words[whole ? 'wholeBetween' : 'between'](given, min, max),
      );
    }
    return n;
  };
  const choice = <T extends string>(name: OptionName, allowed: readonly T[], fallback: T): T => {
    const value = text(name);
    if (value === undefined) return fallback;
    if (!allowed.includes(value as T))
      throw new UsageError(words.oneOf(`${name} ${value}`, allowed));
    return value as T;
  };
  /** `MIN:MAX`, or one number where `single` allows it. */
  const range = (
    name: OptionName,
    fallback: [number, number],
    single = false,
  ): [number, number] => {
    const value = text(name);
    if (value === undefined) return fallback;
    const parts = value.split(':').map(toNumber);
    if (single && parts.length === 1 && Number.isFinite(parts[0])) return [parts[0], parts[0]];
    if (parts.length !== 2 || !parts.every(Number.isFinite) || parts[0] > parts[1])
      throw new UsageError(
        words[single ? 'rangeOrOne' : name === 'azimuth' ? 'azimuthForm' : 'range'](
          `${name} ${value}`,
        ),
      );
    return [parts[0], parts[1]];
  };

  // Spoken already, where it is one there is.
  choice('lang', LANGUAGE_NAMES, 'zh');

  const resolution = text('resolution') ?? DEFAULTS.resolution.join('x');
  const size = /^(\d+)[x×*](\d+)$/i.exec(resolution);
  const [width, height] = size ? [Number(size[1]), Number(size[2])] : [0, 0];
  if (!(width >= 1 && height >= 1 && width <= 65536 && height <= 65536))
    throw new UsageError(words.resolution(resolution));
  const aspect = width / height;

  const preset = choice<Preset>('preset', ['orbit', 'turntable', 'free'], 'orbit');
  if (preset === 'free') {
    const limit = FREE_UNLIMITED.find((name) => values[name] !== undefined);
    if (limit) throw new UsageError(words.notWithFree(limit));
  }
  const azimuth = range('azimuth', FULL_AZIMUTH);
  if (azimuth[0] === azimuth[1] || azimuth[1] - azimuth[0] > 360)
    throw new UsageError(words.azimuth(String(text('azimuth'))));
  const elevation = range('elevation', PRESET_ELEVATION[preset]);
  if (elevation[0] < -90 || elevation[1] > 90)
    throw new UsageError(words.elevation(String(text('elevation'))));
  if (flag('allow-cavities') && preset !== 'free')
    throw new UsageError(words.needs('allow-cavities', 'preset free'));
  const distance = text('distance') === undefined ? null : range('distance', [0, 0], true);
  if (distance && !(distance[0] > 0))
    throw new UsageError(words.distance(String(text('distance'))));

  const lens: Lens = { fovY: number('fov', DEFAULTS.fov, 1, 179), aspect, ortho: flag('ortho') };
  if (text('lens') !== undefined) {
    if (text('fov') !== undefined) throw new UsageError(words.notBoth('fov', 'lens'));
    // As Blender with sensor fit "Auto": the sensor width lies along the longer side.
    const half = number('sensor', 36, 1, 1000) / 2 / number('lens', 50, 1, 10000);
    lens.fovY = (2 * Math.atan(aspect >= 1 ? half / aspect : half)) / DEG;
  } else if (text('sensor') !== undefined) {
    throw new UsageError(words.needs('sensor', 'lens'));
  }

  const cameras = text('cameras') ?? null;
  let goal: Goal;
  if (command === 'evaluate') {
    if (!cameras) throw new UsageError(words.evaluateNeeds);
    for (const name of ['views', 'coverage', 'exact', 'of', 'max-views'] as const)
      if (values[name] !== undefined) throw new UsageError(words.onlyFor(name, 'plan'));
    goal = { kind: 'evaluate', compare: !flag('no-compare') };
  } else {
    if (values['no-compare'] !== undefined)
      throw new UsageError(words.onlyFor('no-compare', 'evaluate'));
    if (text('coverage') !== undefined) {
      if (values.views !== undefined || values.exact !== undefined)
        throw new UsageError(words.notBoth('views', 'coverage'));
      const percent = toNumber((text('coverage') as string).replace(/%$/, ''));
      // A share like 0.95 would otherwise be taken for under one percent.
      if (!(percent > 1 && percent <= 100))
        throw new UsageError(words.coverage(String(text('coverage'))));
      goal = {
        kind: 'coverage',
        coverage: percent / 100,
        of: choice<Denominator>('of', ['all', 'exterior', 'reachable'], 'exterior'),
        maxViews: number('max-views', DEFAULTS.maxViews, 1, 1000, true),
      };
    } else {
      for (const name of ['of', 'max-views'] as const)
        if (values[name] !== undefined) throw new UsageError(words.needs(name, 'coverage'));
      goal = {
        kind: 'views',
        views: number('views', DEFAULTS.views, 1, 1000, true),
        exact: flag('exact'),
      };
    }
  }
  const minViews = number('min-views', 1, 1, 100, true);
  if (goal.kind === 'views' && minViews > goal.views)
    throw new UsageError(words.minViews(minViews, 'views', goal.views));
  if (goal.kind === 'coverage' && minViews > goal.maxViews)
    throw new UsageError(words.minViews(minViews, 'max-views', goal.maxViews));

  const progressMode = () => {
    const mode = choice('progress', ['text', 'json'], 'text');
    if (!flag('quiet')) return mode;
    if (values.progress !== undefined) throw new UsageError(words.notBoth('progress', 'quiet'));
    return 'none';
  };
  const exportText = text('export');
  const exports = [...new Set((exportText ?? '').split(',').map((id) => id.trim()))].filter(
    (id) => id !== '',
  );
  if (exportText !== undefined && exports.length === 0) throw new UsageError(words.noFormat);
  const unknown = exports.find((id) => !exporterOf(id));
  if (unknown)
    throw new UsageError(
      words.unknownFormat(
        unknown,
        EXPORTERS.map((e) => e.id),
      ),
    );
  if (values['export-dir'] !== undefined && exportText === undefined)
    throw new UsageError(words.needs('export-dir', 'export'));
  if (lens.ortho) {
    const flat = exports.find((id) => !exporterOf(id)?.orthographic);
    if (flat) throw new UsageError(words.noOrthographic(flat));
  }

  const aimText = text('aim');
  const aim = aimText?.split(',').map(toNumber);
  if (aim && (aim.length !== 3 || !aim.every(Number.isFinite)))
    throw new UsageError(words.aim(String(aimText)));

  return {
    command: command as Command,
    model,
    goal,
    minViews,
    constraints: {
      upAxis: choice('up', ['y', 'z'], 'y'),
      lens,
      azimuth,
      elevation,
      distance,
      frameAll: !flag('no-frame-all'),
      free: preset === 'free',
      cavities: flag('allow-cavities'),
    },
    preset,
    aim: aim as Vec3 | undefined,
    sides: choice('sides', ['front', 'either', 'both'], 'front'),
    transparent: choice('transparent', ['opaque', 'ignore'], 'opaque'),
    maxIncidence: number('max-incidence', 90, 1, 90),
    minDensity: number('min-density', 0, 0, 1e12),
    resolution: [width, height],
    cameras,
    candidates: number('candidates', DEFAULTS.candidates, 1, 100_000, true),
    samples: number('samples', DEFAULTS.samples, 100, 10_000_000, true),
    checkSamples: number('check-samples', DEFAULTS.checkSamples, 100, 10_000_000, true),
    seed: number('seed', DEFAULTS.seed, 0, 2 ** 32 - 1, true),
    threads: text('threads') === undefined ? null : number('threads', 1, 1, 64, true),
    output: text('output') ?? null,
    report: text('report') ?? null,
    exports,
    exportDir: text('export-dir') ?? null,
    flipNormals: flag('flip-normals'),
    maxBytes: number('max-size', 1024, 0.000001, 1_000_000) * 2 ** 20,
    progress: progressMode(),
  };
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: joinNegativeValues(argv),
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };
    // Node names the option first, in quotes, as '--name', '--name <value>' or '-n, --name':
    // the long form is taken, without what follows it.
    const quoted = /'([^']*)'/.exec(message)?.[1] ?? '';
    const name = quoted.replace(/^-\w, /, '').replace(/ .*$/, '');
    if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') throw new UsageError(t.cli.unknownOption(name));
    if (code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
      throw new UsageError(
        // 'ambiguous': another option comes where the value should be.
        /argument (missing|is ambiguous)/.test(message)
          ? t.cli.valueMissing(name)
          : t.cli.valueNotTaken(name),
      );
    }
    throw new UsageError(message);
  }
}

/** `--elevation -10:60` would be read as two options; joined, it is one with its value. */
function joinNegativeValues(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].startsWith('--') ? argv[i].slice(2) : '';
    const next = argv[i + 1];
    const takesValue = (OPTIONS as Record<string, { type: string }>)[name]?.type === 'string';
    if (takesValue && next !== undefined && /^-[\d.]/.test(next)) {
      out.push(`${argv[i]}=${next}`);
      i++;
    } else out.push(argv[i]);
  }
  return out;
}

/** The options a config file gives: an object keyed by option name. */
function configValues(config: unknown): Values {
  if (typeof config !== 'object' || config === null || Array.isArray(config))
    throw new UsageError(t.cli.configNotObject);
  const values: Values = {};
  for (const [name, value] of Object.entries(config)) {
    if (!(name in OPTIONS) || name === 'config' || name === 'help')
      throw new UsageError(t.cli.configUnknown(name));
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
      throw new UsageError(t.cli.configValue(name));
    values[name as OptionName] = typeof value === 'number' ? String(value) : value;
  }
  return values;
}
