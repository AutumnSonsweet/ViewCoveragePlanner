/** How the page writes numbers, and the texts it makes of several parts. */
import { count } from '../text/format.ts';
import { t } from '../text/index.ts';
import type { ModelInfo } from './document.ts';
import type { Limit, Typed } from './params.ts';

/** The limits in use on where cameras may stand, in a few words. */
export function limitsText({ limits, ...typed }: Pick<Typed, 'limits' | Limit>): string {
  const names = t.form.limits;
  const used = (Object.keys(names) as Limit[]).filter((limit) => limits[limit]);
  if (used.length === 0) return t.form.anywhere;
  if (used.length > 1) return t.form.several(used.map((limit) => names[limit]));
  const [low, high] = typed[used[0]];
  const unit = used[0] === 'distance' ? ' R' : '°';
  return t.form.limit(names[used[0]], `${low}${unit}`, `${high}${unit}`);
}

export { count };
/** A minus sign as wide as a digit, not a hyphen. */
export const signed = (text: string) => text.replace('-', '−');
export const degrees = (value: number) => `${signed(String(Math.round(value * 10) / 10))}°`;

/**
 * Writes lengths of a model in its own units, all to as many places.
 * @param radius of the model: a thousandth of it still shows
 */
export function lengths(radius: number, units: 'm' | null): (length: number) => string {
  const places = Math.min(10, Math.max(0, 2 - Math.floor(Math.log10(radius))));
  return (length) =>
    `${length.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })}${units ? ` ${units}` : ''}`;
}

/** A share in percent, to a tenth. Never says all, or nothing, of what is not. */
export function percent(share: number): string {
  const tenths = Math.round(share * 1000);
  if (share > 0 && tenths === 0) return '<0.1%';
  return `${((share < 1 ? Math.min(tenths, 999) : tenths) / 10).toFixed(1)}%`;
}

export interface Remark {
  /** Whether it can make the numbers wrong, and not only says how the file was read. */
  serious: boolean;
  text: string;
}

/** What the check of the mesh found, a line to each. */
export function meshRemarks({
  inspection: r,
  notes,
  flipped_normals: flipped,
}: Pick<ModelInfo, 'inspection' | 'notes' | 'flipped_normals'>): Remark[] {
  const out: Remark[] = [];
  const say = (text: string, serious = false) => out.push({ serious, text });
  const words = t.remarks;
  if (r.inward_normals) say(words.inward, true);
  if (flipped) say(words.flipped);
  if (r.inconsistent_edges > 0) say(words.inconsistent(r.inconsistent_edges), true);
  if (r.boundary_edges > 0) say(words.boundary(r.boundary_edges));
  if (r.non_manifold_edges > 0) say(words.nonManifold(r.non_manifold_edges));
  if (r.duplicate_faces > 0) say(words.duplicate(r.duplicate_faces));
  if (r.degenerate_faces > 0) say(words.degenerate(r.degenerate_faces));
  if (r.invalid_faces > 0) say(words.invalid(r.invalid_faces));
  if (r.transparent_faces > 0) say(words.transparent(r.transparent_faces));
  for (const note of notes) {
    if (note.code === 'extension-mismatch')
      say(words.otherFormat(note.extension, note.format.toUpperCase()));
    else if (note.code === 'bad-indices') say(words.badIndices(note.faces));
    else if (note.code === 'non-triangles') say(words.nonTriangles(note.primitives));
    else if (note.code === 'rest-pose') say(words.restPose(note.meshes));
    else if (note.code === 'incomplete') say(words.incomplete, true);
    else say(words.instanced, true);
  }
  return out;
}

/** Pictures the model refers to that did not come with it. */
export function missingText(files: string[]): string {
  return t.problems.missing(files.slice(0, 3), files.length);
}
