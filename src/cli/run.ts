/** One run of the command line, from its arguments to its exit status. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, relative, resolve } from 'node:path';
import { buildDocument, modelInfo, placed } from '../app/document.ts';
import { otherModel } from '../app/match.ts';
import { renderInspection, renderReport, renderSummary } from '../app/report.ts';
import { planOptions } from '../app/request.ts';
import { add, fitDistance, moved } from '../core/camera.ts';
import { quicken } from '../core/fast-rays.ts';
import { inspectMesh } from '../core/inspect.ts';
import { boundsOf, triangleGeometry, turned } from '../core/mesh.ts';
import { cloudOf, plan, type Stage } from '../core/plan.ts';
import { PlanError, prepareScene } from '../core/scene.ts';
import { ConstraintError, cameraSpace, FRAME_MARGIN } from '../core/space.ts';
import { type ExportInput, exporterOf, exportProblem, viewNames } from '../export/index.ts';
import { modelMessage } from '../io/message.ts';
import { ModelError } from '../io/model.ts';
import { DEFAULT_THREADS, rayPool } from '../node/ray-pool.ts';
import { type Language, speak, t } from '../text/index.ts';
import { languageAsked, parseCommandLine, type Request, UsageError, usage } from './args.ts';
import { FileError, readCameras, readLimited, readModel, systemMessage } from './files.ts';

export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** The folder relative paths start from. */
  cwd: string;
  /** Whether stderr is a terminal, where a line of progress can be written over. */
  live?: boolean;
  /** What to speak where `--lang` does not say. */
  language: Language;
}

/** Exit statuses: done, could not be done, asked for wrongly. */
const OK = 0;
const FAILED = 1;
const USAGE_ERROR = 2;

export async function run(argv: string[], io: Io): Promise<number> {
  speak(languageAsked(argv) ?? io.language);
  let request: Request | 'help';
  try {
    request = parseCommandLine(argv, (path) => {
      const file = resolve(io.cwd, path);
      try {
        return JSON.parse(new TextDecoder().decode(readLimited(file, 2 ** 20)));
      } catch (error) {
        if (error instanceof FileError) throw new UsageError(`--config ${path}: ${error.message}`);
        throw new UsageError(`--config ${path}: ${t.cameras.notJson}`);
      }
    });
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.stderr(`vcp: ${error.message}\n${t.cli.see}\n`);
    return USAGE_ERROR;
  }
  if (request === 'help') {
    io.stdout(usage());
    return OK;
  }
  try {
    await execute(request, io);
    return OK;
  } catch (error) {
    const message = failureMessage(error, request, io.cwd);
    if (message === null) throw error;
    io.stderr(`vcp: ${message}\n`);
    return FAILED;
  }
}

async function execute(request: Request, io: Io): Promise<void> {
  const progress = progressWriter(io.stderr, request.progress, io.live === true);
  const path = resolve(io.cwd, request.model);

  progress.step('read');
  const model = await readModel(path, request.maxBytes);
  if (request.flipNormals) model.mesh = turned(model.mesh);
  const { origin } = model.mesh;
  const geometry = triangleGeometry(model.mesh);
  const inspection = inspectMesh(model.mesh, geometry);
  const info = (bounds = boundsOf(model.mesh, geometry)) =>
    modelInfo(
      basename(path),
      model.format,
      model.units,
      bounds,
      origin,
      request.flipNormals,
      inspection,
      model.notes,
    );
  if (request.command === 'inspect') {
    progress.end();
    io.stdout(renderInspection(info()));
    return;
  }

  progress.step('prepare');
  const scene = prepareScene(model.mesh, { shared: true, transparent: request.transparent });
  quicken(scene.bvh);
  const { aim } = planOptions(request, origin);
  const bounds = aim ? boundsOf(scene.mesh, scene.geometry, aim) : scene.bounds;
  // Asked for before any thread is started: constraints that leave no room end the run here.
  const space = cameraSpace(bounds, request.constraints);
  const given = request.cameras
    ? readCameras(resolve(io.cwd, request.cameras), request.maxBytes, {
        position: [0, 0, 0],
        target: add(scene.bounds.center, origin),
        upAxis: space.upAxis,
        up: space.upAxis === 'y' ? [0, 1, 0] : [0, 0, 1],
        fovY: space.lens.fovY,
        aspect: space.lens.aspect,
        ...(space.lens.ortho ? { orthoHalfHeight: space.orthoHalfHeight } : {}),
      })
    : null;
  if (given && request.progress === 'text') {
    const other = otherModel(given, info(scene.bounds));
    for (const remark of [...given.remarks, ...(other ? [other] : [])])
      io.stderr(`${request.cameras}: ${remark}\n`);
  }

  const rays = rayPool(scene.bvh, request.threads ?? DEFAULT_THREADS);
  try {
    const result = await plan(
      scene,
      planOptions(request, origin, given?.cameras),
      { select: rays, verify: rays },
      (stage, done, total) => progress.step(stage, done, total),
    );
    progress.end();

    const document = buildDocument(info(scene.bounds), request, result, origin);
    const stem = basename(path, extname(path));
    const files = {
      cameras: request.output ?? `${stem}.vcp.json`,
      report: request.report ?? `${stem}.vcp.md`,
    };
    write(resolve(io.cwd, files.cameras), `${JSON.stringify(document, null, 2)}\n`);
    write(resolve(io.cwd, files.report), renderReport(document));
    io.stdout(renderSummary(document, files));
    if (request.exports.length > 0) {
      const cameras = result.views.map((view) => moved(view.camera, origin));
      const folder = request.exportDir ?? `${stem}.vcp`;
      // There and back, as the cameras of the page come.
      const seen = planOptions(request, origin, cameras);
      const points = request.exports.some((id) => exporterOf(id)?.points)
        ? placed(await cloudOf(scene, seen, seen.given, rays), origin)
        : undefined;
      const done = exportCameras(
        request,
        {
          points,
          views: viewNames(cameras.length).map((name, i) => ({ name, camera: cameras[i] })),
          width: request.resolution[0],
          height: request.resolution[1],
          format: model.format,
          up: request.constraints.upAxis,
          sphere: { center: add(scene.bounds.center, origin), radius: scene.bounds.radius },
        },
        resolve(io.cwd, folder),
      );
      io.stdout(`${done ? t.summary.exported(folder, request.exports) : t.summary.notExported}\n`);
    }
  } finally {
    await rays.close();
  }
}

/**
 * Writes the cameras in the formats asked for, into `folder`; false when there are none to
 * write. Every format is checked before any is written.
 */
function exportCameras(request: Request, input: ExportInput, folder: string): boolean {
  if (input.views.length === 0) return false;
  const exporters = request.exports.map(
    (id) => exporterOf(id) as NonNullable<ReturnType<typeof exporterOf>>,
  );
  for (const exporter of exporters) {
    const problem = exportProblem(exporter, input);
    if (problem) throw new ExportError(`--export ${exporter.id}: ${problem}`);
  }
  for (const exporter of exporters) {
    for (const file of exporter.write(input)) {
      const path = resolve(folder, file.path);
      try {
        mkdirSync(dirname(path), { recursive: true });
      } catch (error) {
        throw new FileError(dirname(path), t.cli.noFolder(systemMessage(error)));
      }
      write(path, file.text);
    }
  }
  return true;
}

/** Cameras that cannot be written in a format asked for; the message is ready to print. */
class ExportError extends Error {}

function write(path: string, text: string): void {
  try {
    writeFileSync(path, text);
  } catch (error) {
    const missing = (error as { code?: string }).code === 'ENOENT';
    throw new FileError(
      path,
      t.cli.notWritten(missing ? t.cli.noSuchFolder : systemMessage(error)),
    );
  }
}

/** The steps a run goes through, by the names `--progress json` gives them. */
type Step = 'read' | 'prepare' | Stage;

/**
 * Progress on stderr. `text`: a line to a step, with the time it took, and on a terminal its
 * progress meanwhile. `json`: one object to a line, `{"step", "done", "total"}` as it goes (at
 * most once per percent) and `{"step", "seconds"}` when it ends.
 */
function progressWriter(print: (text: string) => void, mode: Request['progress'], live: boolean) {
  let step: Step | null = null;
  let started = 0;
  let shown = -1;
  const end = () => {
    if (step && mode !== 'none') {
      const seconds = Number(((performance.now() - started) / 1000).toFixed(1));
      print(
        mode === 'json'
          ? `${JSON.stringify({ step, seconds })}\n`
          : `${live ? '\r\x1b[K' : ''}${t.steps[step]}: ${seconds.toFixed(1)} s\n`,
      );
    }
    step = null;
  };
  return {
    step(next: Step, done?: number, total?: number) {
      if (next !== step) {
        end();
        step = next;
        started = performance.now();
        shown = -1;
      }
      if (done === undefined || !total || mode === 'none' || (mode === 'text' && !live)) return;
      const percent = Math.floor((100 * done) / total);
      if (percent === shown) return;
      shown = percent;
      print(
        mode === 'json'
          ? `${JSON.stringify({ step, done, total })}\n`
          : `\r\x1b[K${t.steps[step]}: ${percent}% (${done}/${total})`,
      );
    },
    end,
  };
}

/** The message for an error that is the input's fault; `null` for one that is a fault here. */
function failureMessage(error: unknown, request: Request, cwd: string): string | null {
  if (error instanceof FileError) {
    // The file by the name it was given; one that was not named, from the working folder.
    const named = [request.model, request.cameras, request.output, request.report].find(
      (name) => name !== null && resolve(cwd, name) === error.path,
    );
    const local = relative(cwd, error.path);
    const shown = named ?? (local.startsWith('..') || isAbsolute(local) ? error.path : local);
    return `${shown}: ${error.message}`;
  }
  if (error instanceof ModelError) return `${request.model}: ${modelMessage(error)}`;
  if (error instanceof PlanError) {
    if (error.code === 'no-area') return `${request.model}: ${t.cli.noArea}`;
    if (error.code === 'all-transparent') return `${request.model}: ${t.cli.allTransparent}`;
    if (error.code === 'more-given-than-views') return t.cli.moreGiven;
    if (error.code === 'too-large') return t.cli.tooLarge(error.message.split(': ')[1]);
    if (error.code === 'bad-camera') return `${request.cameras}: ${t.cli.badCamera(error.message)}`;
    if (error.code === 'min-views-above-views')
      return t.cli.minViewsGiven(request.minViews, request.cameras);
    return error.message;
  }
  if (error instanceof ConstraintError) return constraintMessage(error.message, request);
  if (error instanceof ExportError) return error.message;
  return null;
}

function constraintMessage(code: string, request: Request): string {
  const { lens } = request.constraints;
  switch (code) {
    case 'azimuth':
      return t.cli.azimuthRange;
    case 'elevation':
      return t.cli.elevationRange;
    case 'distance':
      return t.cli.distanceOrder;
    case 'distance-frame':
      return t.cli.distanceFrame(fitDistance(1, lens, FRAME_MARGIN).toFixed(2));
    case 'distance-inside':
      return t.cli.distanceInside;
    default:
      return t.cli.badLens(code);
  }
}
