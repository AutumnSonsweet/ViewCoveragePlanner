/** Reading what the command line names: the model, with the files it refers to, and cameras. */
import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { CamerasError } from '../export/json.ts';
import { type CameraDefaults, type CamerasRead, readCameraTexts } from '../export/read.ts';
import { decodersFor } from '../io/decoders.ts';
import { type Model, parseModel } from '../io/model.ts';
import { dracoWasm } from '../node/draco-wasm.ts';
import { t } from '../text/index.ts';

/** A file that cannot be used; the message is ready to print after the file's name. */
export class FileError extends Error {
  path: string;
  /** Whether it is not there at all. */
  missing: boolean;
  constructor(path: string, message: string, missing = false) {
    super(message);
    this.path = path;
    this.missing = missing;
  }
}

/**
 * The file's bytes. Its size is asked first, so that a file over the limit is turned away
 * without being read.
 */
export function readLimited(path: string, maxBytes: number): Uint8Array {
  let size: number;
  try {
    const stat = statSync(path);
    if (stat.isDirectory()) throw new FileError(path, t.cli.isFolder);
    size = stat.size;
  } catch (error) {
    if (error instanceof FileError) throw error;
    throw new FileError(path, systemMessage(error), codeOf(error) === 'ENOENT');
  }
  if (size > maxBytes) {
    throw new FileError(path, t.cli.tooBig(sizeText(size), sizeText(maxBytes)));
  }
  try {
    return readFileSync(path);
  } catch (error) {
    throw new FileError(path, systemMessage(error));
  }
}

function sizeText(bytes: number): string {
  return bytes < 2 ** 20 ? t.cli.bytes(Math.floor(bytes)) : `${(bytes / 2 ** 20).toFixed(1)} MB`;
}

const codeOf = (error: unknown) => (error as { code?: string }).code;

export function systemMessage(error: unknown): string {
  const code = codeOf(error);
  if (code === 'ENOENT') return t.cli.notFound;
  if (code === 'EACCES' || code === 'EPERM') return t.cli.noAccess;
  if (code === 'EISDIR') return t.cli.isFolder;
  if (code === 'ERR_FS_FILE_TOO_LARGE') return t.cli.noMemory;
  return code ? t.cli.systemCode(code) : t.cli.system;
}

/**
 * Reads a model. Files a .gltf refers to are looked for beside it, and nowhere above its
 * folder; all the files together stay under the limit.
 */
export async function readModel(path: string, maxBytes: number): Promise<Model> {
  const bytes = readLimited(path, maxBytes);
  const decoders = await decodersFor(bytes, dracoWasm);
  const folder = resolve(dirname(path));
  let left = maxBytes - bytes.length;
  const external = (uri: string) => {
    const file = resolve(folder, uri);
    // A folder that is a drive's root ends in the separator already.
    if (!file.startsWith(folder.endsWith(sep) ? folder : folder + sep)) return null;
    try {
      const data = readLimited(file, left);
      left -= data.length;
      return data;
    } catch (error) {
      if (error instanceof FileError && error.missing) return null;
      throw error;
    }
  };
  return parseModel(bytes, basename(path), external, decoders);
}

/**
 * Cameras from a file of them, or from the folder of a COLMAP text model: see `readCameraTexts`.
 * Either file of such a model will do for both.
 */
export function readCameras(path: string, maxBytes: number, defaults: CameraDefaults): CamerasRead {
  const isFolder = statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
  const folder = isFolder ? path : dirname(path);
  const paths =
    isFolder || /(cameras|images)\.txt$/i.test(path)
      ? ['cameras.txt', 'images.txt'].map((name) => join(folder, name))
      : [path];
  try {
    const files = paths.map((file) => ({
      name: basename(file),
      text: new TextDecoder().decode(readLimited(file, maxBytes)),
    }));
    return readCameraTexts(files, defaults);
  } catch (error) {
    if (error instanceof CamerasError) throw new FileError(path, error.message);
    throw error;
  }
}
