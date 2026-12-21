/** Draco's decoder where npm put it. */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

export function dracoWasm(): Promise<Uint8Array> {
  return readFile(createRequire(import.meta.url).resolve('draco3d/draco_decoder.wasm'));
}
