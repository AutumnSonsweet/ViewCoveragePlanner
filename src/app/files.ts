/** Which of the files given is the model, and which of them it refers to. */
import { formatList } from '../io/message.ts';
import { FORMATS } from '../io/model.ts';
import { t } from '../text/index.ts';

/** The most the page takes on, in bytes of all the files and in triangles; the command line takes more. */
export const PAGE_BYTES = 512 * 2 ** 20;
export const PAGE_TRIANGLES = 5_000_000;

/** A file with the path it has below what was dropped or chosen. */
export interface Named {
  path: string;
  size: number;
}

/**
 * The model among the files, or what is wrong with them. Pictures and buffers that come with a
 * glTF are no models; a single file is always tried, whatever it is called.
 */
export function pickModel<T extends Named>(files: T[]): { model: T } | { error: () => string } {
  if (files.length === 0) return { error: () => t.problems.noFiles };
  const models = files.filter((file) => isModel(file.path));
  if (models.length > 1) {
    const names = models.slice(0, 3).map((file) => baseName(file.path));
    return { error: () => t.problems.severalModels(models.length, names) };
  }
  if (models.length === 1) return { model: models[0] };
  if (files.length === 1) return { model: files[0] };
  return { error: () => t.problems.noModel(formatList()) };
}

/**
 * The file a model names by a path from its own folder. Files picked in a dialog come without
 * their folders, so one of that name is taken where the path itself is not there.
 */
export function findFile<T extends Named>(files: T[], model: T, uri: string): T | null {
  const folder = model.path.slice(0, model.path.length - baseName(model.path).length);
  const wanted = clean(folder + uri);
  const name = baseName(wanted).toLowerCase();
  return (
    files.find((file) => clean(file.path) === wanted) ??
    files.find((file) => baseName(file.path).toLowerCase() === name) ??
    null
  );
}

export function baseName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
}

function isModel(path: string): boolean {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  return (FORMATS as string[]).includes(extension);
}

/** The path without `.` and `..`. */
function clean(path: string): string {
  const out: string[] = [];
  for (const part of path.split(/[/\\]/)) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}
