/**
 * The formats cameras are exported in. Each is one file of this folder, written from
 * `ExportInput` alone; a new format is a new file and a line here.
 */

import { t } from '../text/index.ts';
import { blender } from './blender.ts';
import { bundler } from './bundler.ts';
import { colmap } from './colmap.ts';
import { gltf } from './gltf.ts';
import { json } from './json.ts';
import { nerf } from './nerf.ts';
import type { Exporter, ExportInput } from './pose.ts';

export const EXPORTERS: Exporter[] = [blender, colmap, nerf, gltf, bundler, json];

export function exporterOf(id: string): Exporter | undefined {
  return EXPORTERS.find((exporter) => exporter.id === id);
}

/** Why these cameras cannot be written in this format; `null` when they can. */
export function exportProblem(exporter: Exporter, input: ExportInput): string | null {
  const { views, width, height } = input;
  if (!exporter.orthographic) {
    const i = views.findIndex(({ camera }) => camera.orthoHalfHeight !== undefined);
    if (i >= 0) return t.cameras.orthographic(i + 1, exporter.name);
  }
  if (exporter.oneShape) {
    const i = views.findIndex(
      ({ camera }) => Math.abs((camera.aspect * height) / width - 1) > 1e-9,
    );
    if (i >= 0) return t.cameras.otherAspect(i + 1, `${width}x${height}`, exporter.name);
  }
  return null;
}

export type { Exporter, ExportFile, ExportInput } from './pose.ts';
export { viewNames } from './pose.ts';
