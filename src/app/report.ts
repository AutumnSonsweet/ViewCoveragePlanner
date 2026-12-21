/**
 * The report for people, and the few lines printed when a run ends. Both are worded from the
 * document alone, so they cannot say anything the file of cameras does not.
 */

import { MISS_REASONS } from '../core/plan.ts';
import type { TransparentMode } from '../core/scene.ts';
import type { ImportNote } from '../io/common.ts';
import { t } from '../text/index.ts';
import type { Document, Inspection, ModelInfo, Share } from './document.ts';

const percent = (share: number) => `${(share * 100).toFixed(2)}%`;
const interval = ([low, high]: [number, number]) => `${percent(low)}–${percent(high)}`;
const fixed = (value: number, digits = 2) => value.toFixed(digits);
/** A length or an area to four figures; in plain digits wherever four figures allow. */
function measure(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const text = value.toPrecision(4);
  return text.includes('e') ? Number(text).toString() : text;
}

function table(head: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

/** What the run found, in one sentence. Never more than "found": the search is not exhaustive. */
function headline(doc: Document): string {
  const { result, settings } = doc;
  const words = t.report;
  const goal = settings.goal as { views?: number; exact?: boolean; max_views?: number };
  const exterior = result.coverage.exterior;
  const covered = words.covered(percent(exterior.coverage), interval(exterior.interval));
  if (settings.command === 'evaluate') {
    const other = result.comparison ? words.comparison(percent(result.comparison.coverage)) : '';
    return `${words.evaluated(result.views, covered)}${other}`;
  }
  if (result.views === 0) return words.nothing;
  const k = result.min_views?.views ?? 1;
  const lines = [words.found(result.views, covered)];
  if (result.min_views) {
    const atLeast = result.min_views.coverage.exterior;
    lines[0] += words.atLeast(k, percent(atLeast.coverage), interval(atLeast.interval));
  }
  if (result.target) {
    const key = result.target.of as keyof typeof words.surfaces;
    const got = (result.min_views?.coverage ?? result.coverage)[key].coverage;
    const asked = words.asked(k, key, percent(result.target.coverage));
    lines.push(
      result.target.reached
        ? words.reached(asked)
        : words.notReached(asked, goal.max_views, percent(got)),
    );
  }
  if (result.ran_out_at !== null) {
    let more = '';
    if (goal.exact && goal.views !== undefined) {
      more =
        result.views < goal.views
          ? words.notFilled(settings.candidates, goal.views)
          : words.filled(result.views - result.ran_out_at);
    }
    lines.push(`${words.ranOut(result.ran_out_at)}${more}`);
  }
  return lines.join('\n\n');
}

/**
 * What is wrong with the mesh, each with the numbers it bears on; `transparent`, how the run
 * took materials that can be seen through, when there was a run.
 */
export function meshRemarks(
  inspection: Inspection,
  notes: ImportNote[],
  transparent?: TransparentMode,
): string[] {
  const out: string[] = [];
  const words = t.report.remarks;
  for (const note of notes) {
    if (note.code === 'extension-mismatch')
      out.push(words.otherFormat(note.extension, note.format.toUpperCase()));
    else if (note.code === 'bad-indices') out.push(words.badIndices(note.faces));
    else if (note.code === 'non-triangles') out.push(words.nonTriangles(note.primitives));
    else if (note.code === 'rest-pose') out.push(words.restPose(note.meshes));
    else if (note.code === 'incomplete') out.push(words.incomplete);
    else out.push(words.instanced);
  }
  const r = inspection;
  if (r.transparent_faces > 0) {
    const say =
      transparent === undefined
        ? words.transparent
        : { opaque: words.transparentOpaque, ignore: words.transparentIgnored }[transparent];
    out.push(say(r.transparent_faces, measure(r.transparent_area)));
  }
  if (r.invalid_faces > 0) out.push(words.invalid(r.invalid_faces));
  if (r.degenerate_faces > 0) out.push(words.degenerate(r.degenerate_faces));
  if (r.duplicate_faces > 0) out.push(words.duplicate(r.duplicate_faces));
  if (r.boundary_edges > 0) out.push(words.boundary(r.boundary_edges));
  if (r.non_manifold_edges > 0) out.push(words.nonManifold(r.non_manifold_edges));
  if (r.inconsistent_edges > 0) out.push(words.inconsistent(r.inconsistent_edges));
  if (r.inward_normals) out.push(words.inward);
  return out;
}

/** Whether the mesh shows its back to the cameras, and only fronts count. */
export function turnedInwards({ model: { inspection }, settings }: Document): boolean {
  const { inward_normals: inward, consistent_normals: consistent } = inspection;
  return settings.sides === 'front' && (inward === true || !consistent);
}

/**
 * Why nothing was seen, when it is the normals: seen from its wrong side, all of it would be put
 * down to being inside. `null` otherwise.
 */
function seenFromBehind(doc: Document): string | null {
  if (doc.result.views > 0 || !turnedInwards(doc)) return null;
  const { inspection } = doc.model;
  const words = t.report.remarks;
  return inspection.inward_normals
    ? words.inward
    : words.inconsistent(inspection.inconsistent_edges);
}

const yesOrNo = (value: unknown) => (value ? t.report.yes : t.report.no);

export function inspectionRows(model: ModelInfo): [string, string][] {
  const r = model.inspection;
  const words = t.report.mesh;
  const size = model.bounds.max.map((v, axis) => measure(v - model.bounds.min[axis])).join(' × ');
  return [
    [words.format, model.format.toUpperCase()],
    [words.units, model.units === 'm' ? words.metres : words.noUnits],
    [words.faces, String(r.triangles)],
    [words.vertices, words.welded(r.vertices, r.welded_vertices)],
    [words.components, String(r.components)],
    [words.area, measure(r.surface_area)],
    [words.bounds, size],
    [words.watertight, yesOrNo(r.watertight)],
    [words.consistent, yesOrNo(r.consistent_normals)],
    ...(model.flipped_normals ? [[words.normals, words.flipped] as [string, string]] : []),
    [words.boundary, String(r.boundary_edges)],
    [words.nonManifold, String(r.non_manifold_edges)],
    [words.degenerate, String(r.degenerate_faces)],
    [words.duplicate, String(r.duplicate_faces)],
  ];
}

function settingsRows(doc: Document): [string, string][] {
  const s = doc.settings as Record<string, never>;
  const words = t.report.settings;
  const pair = (range: number[]) => words.range(fixed(range[0], 1), fixed(range[1], 1));
  const distances = s.distances as number[];
  const aimed = s.aimed_distance as { farthest: number; nearest: number } | null;
  const made = doc.result.aimed_at_surface;
  const researched = doc.result.researched_cameras;
  const aroundCount = s.candidates - (made?.cameras ?? 0) - researched;
  const candidates = [
    made ? words.around(aroundCount, made.cameras) : String(aroundCount),
    researched > 0 ? words.researched(researched) : '',
    made && made.no_room > 0 ? words.noRoom(made.no_room) : '',
  ].join('');
  const standoff = aimed && words.range(measure(aimed.nearest), measure(aimed.farthest));
  return [
    [words.preset, words.presets[s.preset as keyof typeof words.presets]],
    [words.azimuth, pair(s.azimuth)],
    [words.elevation, pair(s.elevation)],
    [words.distance, t.list(distances.map(measure))],
    ...(standoff ? [[words.standoff, standoff] as [string, string]] : []),
    [words.frameAll, yesOrNo(s.frame_all)],
    [
      words.camera,
      s.projection === 'orthographic' ? words.orthographic : words.perspective(fixed(s.fov_y, 1)),
    ],
    [words.resolution, (s.resolution as number[]).join(' × ')],
    [words.maxIncidence, String(s.max_incidence)],
    [words.minDensity, s.min_density > 0 ? words.density(s.min_density) : words.unlimited],
    [words.sides, words.sidesNames[s.sides as keyof typeof words.sidesNames]],
    [words.overlap, words.atLeast(s.min_views)],
    [words.transparent, s.transparent === 'ignore' ? words.ignored : words.opaque],
    [words.candidates, candidates],
    [words.samples, words.sampled(s.samples, s.check_samples)],
    [words.seed, String(s.seed)],
  ];
}

/** How much of the exterior how many views see: up to two past the views asked, or four. */
function overlapTable(doc: Document): string {
  const { overlap, min_views: wanted } = doc.result;
  const k = wanted?.views ?? 1;
  const shown = overlap
    .slice(0, Math.max(k + 2, 4))
    .filter((level) => level.views <= doc.result.views);
  const rows = shown.map((level) => [
    level.views === k && k > 1 ? `**≥ ${level.views}**` : `≥ ${level.views}`,
    measure(level.area),
    percent(level.share),
  ]);
  const words = t.report;
  const parts = [table([words.overlapHead, words.area, words.ofExterior], rows)];
  if (wanted) {
    parts.push(
      table(
        [words.denominator, words.atLeastHead(k), words.interval],
        (['all', 'exterior', 'reachable'] as const).map((key) => {
          const share = wanted.coverage[key];
          return [
            words.surfaces[key],
            share.area > 0 ? percent(share.coverage) : '—',
            share.area > 0 ? interval(share.interval) : '—',
          ];
        }),
      ),
      words.atLeastNote(k),
    );
  }
  return parts.join('\n\n');
}

export function renderReport(doc: Document): string {
  const { result, model } = doc;
  const evaluating = doc.settings.command === 'evaluate';
  const words = t.report;
  const parts: string[] = [`# ${words.title(model.file)}`, headline(doc)];

  const { exterior, reachable } = result.coverage;
  const most = exterior.area > 0 ? reachable.area / exterior.area : 0;
  const entered = result.cavities.covered_area > 0 || doc.settings.allow_cavities === true;
  const shares: [string, Share][] = [
    ...(['all', 'exterior', 'reachable'] as const).map((key): [string, Share] => [
      words.surfaces[key],
      result.coverage[key],
    ]),
    // What cameras in cavities see is told apart: it is no part of the exterior.
    ...(entered ? [[words.inCavities, result.cavities] as [string, Share]] : []),
  ];
  parts.push(
    `## ${words.coverage}`,
    table(
      [words.denominator, words.area, words.coveredArea, words.coverage, words.interval],
      shares.map(([name, share]) => [
        name,
        measure(share.area),
        measure(share.covered_area),
        share.area > 0 ? percent(share.coverage) : '—',
        share.area > 0 ? interval(share.interval) : '—',
      ]),
    ),
    words.coverageNote(result.check_samples, percent(most)),
  );

  if (result.views > 0) parts.push(`## ${words.overlap}`, overlapTable(doc));

  const missed = MISS_REASONS.filter((reason) => result.missed[reason].area > 0);
  // Once no candidate adds anything on the samples chosen with, more views are not the cure.
  const budgetAdvice = evaluating
    ? words.changeCameras
    : result.ran_out_at === null
      ? words.advices.budget
      : words.moreSamples;
  parts.push(`## ${words.missed}`);
  const behind = seenFromBehind(doc);
  if (behind) parts.push(behind);
  else if (missed.length === 0) parts.push(words.nothingMissed);
  else {
    parts.push(
      table(
        [words.reason, words.area, words.ofAll, words.advice],
        missed.map((reason) => [
          words.reasons[reason],
          measure(result.missed[reason].area),
          percent(result.missed[reason].share),
          reason === 'budget' ? budgetAdvice : words.advices[reason],
        ]),
      ),
    );
  }

  let total = 0;
  const free = doc.settings.preset === 'free';
  parts.push(
    `## ${words.cameras}`,
    table(
      [
        '#',
        words.source,
        ...(free ? [words.kind] : []),
        words.azimuth,
        words.elevation,
        words.distance,
        words.added,
        words.total,
      ],
      doc.cameras.map((camera) => {
        total += camera.new_coverage;
        const kind = camera.in_cavity
          ? words.inCavity
          : camera.source === 'given'
            ? '—'
            : camera.aimed_at_surface
              ? words.aimed
              : words.around;
        return [
          camera.index,
          words.sources[camera.source],
          ...(free ? [kind] : []),
          fixed(camera.azimuth, 1),
          fixed(camera.elevation, 1),
          measure(camera.distance),
          percent(camera.new_coverage),
          percent(total),
        ];
      }),
    ),
    free ? words.camerasNoteFree : words.camerasNote,
  );
  if (result.given_outside_constraints.length > 0) {
    parts.push(words.outside(result.given_outside_constraints));
  }

  if (!evaluating && doc.curve.length > 1) {
    parts.push(
      `## ${words.curve}`,
      table(
        [
          words.views,
          words.exteriorCoverage,
          ...(result.min_views ? [words.curveAtLeast(result.min_views.views)] : []),
        ],
        doc.curve.map((point) => [
          point.views === result.views ? `**${point.views}**` : point.views,
          percent(point.coverage),
          ...(point.coverage_min_views === undefined ? [] : [percent(point.coverage_min_views)]),
        ]),
      ),
    );
    if (result.selection && doc.cameras.every((camera) => camera.source === 'planned')) {
      parts.push(
        words.bound(
          percent(result.selection.coverage),
          result.views,
          percent(result.selection.bound),
        ),
      );
    }
  }

  if (doc.baselines.length > 0) {
    parts.push(
      `## ${words.baselines}`,
      table(
        [words.layout, words.views, words.exteriorCoverage],
        [
          [
            evaluating ? words.givenCameras : words.foundPlan,
            result.views,
            percent(result.coverage.exterior.coverage),
          ],
          ...(result.comparison
            ? [[words.otherSet, result.comparison.views, percent(result.comparison.coverage)]]
            : []),
          ...doc.baselines.map((b) => [
            b.elevation === undefined
              ? (words.layouts[b.layout] ?? b.layout)
              : words.layoutAt(words.layouts[b.layout], fixed(b.elevation, 0)),
            b.views,
            percent(b.coverage),
          ]),
        ],
      ),
      words.baselinesNote,
    );
  }

  parts.push(`## ${words.model}`, table([words.item, words.value], inspectionRows(model)));
  const remarks = meshRemarks(
    model.inspection,
    model.notes,
    doc.settings.transparent as TransparentMode,
  );
  if (remarks.length > 0) parts.push(remarks.map((remark) => `- ${remark}`).join('\n'));

  parts.push(`## ${words.parameters}`, table([words.item, words.value], settingsRows(doc)));
  return `${parts.join('\n\n')}\n`;
}

const shareLine = (of: string, { area, coverage, interval: range }: Share) =>
  t.summary.coverage(of, area > 0 ? `${percent(coverage)}  [${interval(range)}]` : '—');

/** The lines printed when a run ends, a name and a value to each. */
export function renderSummary(doc: Document, files: { cameras: string; report: string }): string {
  const { result, model } = doc;
  const words = t.summary;
  const { surfaces, reasons, inCavities } = t.report;
  const lines = [
    words.model(model.file, model.format.toUpperCase(), model.inspection.triangles),
    words.cameras(result.views),
    ...(['exterior', 'all', 'reachable'] as const).map((key) =>
      shareLine(surfaces[key], result.coverage[key]),
    ),
    ...(result.cavities.covered_area > 0 ? [shareLine(inCavities, result.cavities)] : []),
  ];
  if (result.min_views) {
    const { views, coverage } = result.min_views;
    lines.push(shareLine(words.exteriorAtLeast(views), coverage.exterior));
  }
  const behind = seenFromBehind(doc);
  const missed = MISS_REASONS.filter((reason) => result.missed[reason].area > 0);
  if (behind) lines.push(words.remark(behind));
  else if (missed.length > 0) {
    const shares = missed.map((r) => `${reasons[r]} ${percent(result.missed[r].share)}`);
    lines.push(words.missed(shares));
  }
  const { transparent_faces: transparent } = model.inspection;
  if (transparent > 0) {
    const { ignored, opaque } = t.report.settings;
    lines.push(
      words.transparent(transparent, doc.settings.transparent === 'ignore' ? ignored : opaque),
    );
  }
  if (result.comparison) {
    const { views, coverage } = result.comparison;
    lines.push(words.comparison(views, percent(coverage)));
  }
  if (result.target)
    lines.push(words.target(percent(result.target.coverage), result.target.reached));
  lines.push(words.camerasFile(files.cameras), words.report(files.report));
  return `${lines.join('\n')}\n`;
}

/** What `inspect` prints. */
export function renderInspection(model: ModelInfo): string {
  const rows = inspectionRows(model).map(([name, value]) => `${name}: ${value}`);
  const remarks = meshRemarks(model.inspection, model.notes);
  const { inspected, remark } = t.summary;
  return `${[inspected(model.file), ...rows, ...remarks.map(remark)].join('\n')}\n`;
}
