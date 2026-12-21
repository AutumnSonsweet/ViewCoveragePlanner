/**
 * The pictures the cameras of a plan take, as PNG files. Each is drawn in tiles and written as it
 * is drawn: neither the graphics card nor the page ever holds a whole large picture.
 */
import { NeutralToneMapping, type Object3D, PMREMGenerator, Scene, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PngWriter } from '../app/png.ts';
import type { ExportInput } from '../export/pose.ts';
import { Said, t } from '../text/index.ts';
import { type Lens, lensOf } from './lens.ts';

const TILE = 2048;
/** The most pixels read back at once. */
const STRIP_PIXELS = 2 ** 22;

export interface PictureJob {
  /** What is drawn. */
  object: Object3D;
  /** Whether it has materials that need light; what the page draws has its own. */
  lit: boolean;
  input: ExportInput;
  /** `null`: transparent. */
  background: string | null;
  signal: AbortSignal;
  /** @param done pictures, and parts of one */
  onProgress: (done: number) => void;
}

/** The pictures in turn, no more once given up. @throws when the graphics card has not the memory */
export async function* pictures(job: PictureJob): AsyncGenerator<{ name: string; png: Blob }> {
  const { object, lit, input, background, signal, onProgress } = job;
  const { views, width, height } = input;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  const scene = new Scene();
  try {
    const tile = {
      width: Math.min(width, TILE),
      height: Math.min(height, TILE, Math.max(16, Math.floor(STRIP_PIXELS / width))),
    };
    renderer.setPixelRatio(1);
    renderer.setSize(tile.width, tile.height, false);
    const gl = renderer.getContext();
    if (gl.drawingBufferWidth < tile.width || gl.drawingBufferHeight < tile.height)
      throw new Said(() => t.problems.noCardMemory);
    renderer.setClearColor(background ?? '#000000', background === null ? 0 : 1);
    if (lit) {
      const light = new PMREMGenerator(renderer);
      scene.environment = light.fromScene(new RoomEnvironment(), 0.04).texture;
      // The room is made with Y up.
      if (input.up === 'z') scene.environmentRotation.x = Math.PI / 2;
      renderer.toneMapping = NeutralToneMapping;
    }
    scene.add(object);
    for (const [i, { name, camera }] of views.entries()) {
      const lens = lensOf(camera, input.sphere);
      const png = new PngWriter(width, height, background === null);
      try {
        for (let y = 0; y < height; y += tile.height) {
          const rows = Math.min(tile.height, height - y);
          const strip = new Uint8Array(4 * width * rows);
          for (let x = 0; x < width; x += tile.width) {
            const columns = Math.min(tile.width, width - x);
            aim(lens, camera.aspect, [width, height, x, y, columns, rows]);
            renderer.setViewport(0, 0, columns, rows);
            renderer.render(scene, lens);
            const pixels = new Uint8Array(4 * columns * rows);
            gl.readPixels(0, 0, columns, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            if (gl.isContextLost()) throw new Said(() => t.problems.noCardMemory);
            // What is read starts with the lowest row.
            for (let row = 0; row < rows; row++) {
              const from = 4 * (rows - 1 - row) * columns;
              strip.set(pixels.subarray(from, from + 4 * columns), 4 * (row * width + x));
            }
          }
          if (background === null) divideByAlpha(strip);
          await png.rows(strip);
          onProgress(i + (y + rows) / height);
          // A turn for the page, and for word of a cancel.
          await new Promise((resolve) => setTimeout(resolve));
          if (signal.aborted) return;
        }
        yield { name, png: new Blob(await png.end(), { type: 'image/png' }) };
      } finally {
        png.cancel();
      }
    }
  } finally {
    scene.remove(object);
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

type Part = [width: number, height: number, x: number, y: number, columns: number, rows: number];

/** Turns the camera to a part of its picture. */
function aim(lens: Lens, aspect: number, part: Part): void {
  lens.setViewOffset(...part);
  // Taken from the size of the picture by that; the camera's own is what counts.
  if ('aspect' in lens) lens.aspect = aspect;
  lens.updateProjectionMatrix();
}

/** Drawn colours are multiplied by how opaque they are; in a PNG they are not. */
function divideByAlpha(rgba: Uint8Array): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3];
    if (alpha === 0 || alpha === 255) continue;
    for (let c = i; c < i + 3; c++) rgba[c] = Math.min(255, Math.round((rgba[c] * 255) / alpha));
  }
}
