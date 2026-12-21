/**
 * Checks the Blender script and the glTF cameras in Blender itself: for each model, cameras
 * are exported, Blender imports the model with its default settings, runs cameras.py and
 * imports cameras.gltf, and says where points of the world fall in each picture. Not part of
 * the tests: it needs Blender.
 *
 *   node scripts/check-blender.ts <blender.exe> <model> [<model> ...]
 *
 * Start it at a low priority: Blender inherits it.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/cli/files.ts';
import { type Camera, cameraBasis, DEG, orbitCamera, upVector } from '../src/core/camera.ts';
import { boundsOf, triangleGeometry, type Vec3 } from '../src/core/mesh.ts';
import { makeRng } from '../src/core/rng.ts';
import { blenderAxes } from '../src/export/blender.ts';
import { gltfAxes } from '../src/export/gltf.ts';
import { type ExportInput, exporterOf, viewNames } from '../src/export/index.ts';
import { apply, Y_UP_TO_Z_UP } from '../src/export/pose.ts';

const [blender, ...models] = process.argv.slice(2);
if (!blender || models.length === 0) {
  console.error('usage: node scripts/check-blender.ts <blender.exe> <model> [<model> ...]');
  process.exit(2);
}
const W = 1280;
const H = 720;
const here = dirname(fileURLToPath(import.meta.url));
let failed = false;

for (const path of models) {
  const model = await readModel(resolve(path), 2 ** 30);
  const bounds = boundsOf(model.mesh, triangleGeometry(model.mesh));
  const up = 'y';
  const lens = { fovY: 40, aspect: W / H, ortho: false };
  const orbit = {
    center: bounds.center,
    upAxis: up,
    lens,
    orthoHalfHeight: bounds.radius * 1.1,
    radius: bounds.radius,
  } as const;
  const distance = bounds.radius * 3;
  const cameras: Camera[] = [
    ...[0, 60, 120, 180, 240, 300].map((azimuth, i) =>
      orbitCamera(orbit, azimuth, [-30, 0, 30][i % 3], distance),
    ),
    orbitCamera(orbit, 0, 90, distance),
    orbitCamera(orbit, 45, -90, distance),
    { ...orbitCamera(orbit, 30, 20, distance), fovY: 70, up: upVector('z') },
    { ...orbitCamera(orbit, 200, 10, distance), orthoHalfHeight: bounds.radius * 1.1 },
  ];
  const names = viewNames(cameras.length);
  const input: ExportInput = {
    views: cameras.map((camera, i) => ({ name: names[i], camera })),
    width: W,
    height: H,
    format: model.format,
    up,
    sphere: { center: bounds.center, radius: bounds.radius },
  };
  const folder = join(tmpdir(), 'vcp-blender-check', basename(path));
  mkdirSync(folder, { recursive: true });
  for (const id of ['blender', 'gltf']) {
    for (const file of exporterOf(id)?.write(input) ?? [])
      writeFileSync(join(folder, file.path), file.text);
  }

  // Points in each camera's view, and the pixels they must fall on.
  const rng = makeRng(7);
  const toBlender = blenderAxes(model.format);
  const toGltf = gltfAxes(input);
  const views = cameras.map((camera, i) => {
    const { forward, right, up: u } = cameraBasis(camera);
    const tanY = Math.tan((camera.fovY * DEG) / 2);
    const points: Vec3[] = [];
    const pixels: [number, number][] = [];
    for (let k = 0; k < 25; k++) {
      const depth = distance * (0.3 + rng());
      const [sx, sy] = [2 * rng() - 1, 2 * rng() - 1];
      const [hx, hy] =
        camera.orthoHalfHeight === undefined
          ? [depth * tanY * camera.aspect, depth * tanY]
          : [camera.orthoHalfHeight * camera.aspect, camera.orthoHalfHeight];
      points.push(
        [0, 1, 2].map(
          (a) => camera.position[a] + forward[a] * depth + right[a] * sx * hx + u[a] * sy * hy,
        ) as Vec3,
      );
      pixels.push([(W / 2) * (1 + sx), (H / 2) * (1 - sy)]);
    }
    return {
      name: names[i].replace('.png', ''),
      blender_points: points.map((p) => apply(toBlender, p)),
      gltf_points: points.map((p) => apply(Y_UP_TO_Z_UP, apply(toGltf, p))),
      pixels,
    };
  });
  const spec = {
    model: resolve(path),
    format: model.format,
    width: W,
    height: H,
    cameras_py: join(folder, 'cameras.py'),
    cameras_gltf: join(folder, 'cameras.gltf'),
    views,
  };
  const specPath = join(folder, 'spec.json');
  const outPath = join(folder, 'out.json');
  writeFileSync(specPath, JSON.stringify(spec));

  const run = spawnSync(
    blender,
    [
      '-b',
      '--factory-startup',
      '--python',
      join(here, 'check-blender.py'),
      '--',
      specPath,
      outPath,
    ],
    { encoding: 'utf8', maxBuffer: 2 ** 26 },
  );
  if (run.status !== 0) {
    console.log(`${basename(path)}: Blender exited with ${run.status}\n${run.stderr}${run.stdout}`);
    failed = true;
    continue;
  }
  const out = JSON.parse(readFileSync(outPath, 'utf8'));

  // The model's bounds as Blender imported it, against the turn assumed.
  const corners = [bounds.min, bounds.max].map((c) => apply(toBlender, c));
  const expected = [0, 1, 2].map((a) => [
    Math.min(corners[0][a], corners[1][a]),
    Math.max(corners[0][a], corners[1][a]),
  ]);
  const boundsError = Math.max(
    ...[0, 1, 2].flatMap((a) => [
      Math.abs(out.bounds.min[a] - expected[a][0]),
      Math.abs(out.bounds.max[a] - expected[a][1]),
    ]),
  );
  const worst = (key: 'script_pixels' | 'gltf_pixels') => {
    let error = 0;
    views.forEach((view, i) => {
      const got = out[key][i];
      if (!got) {
        error = Number.POSITIVE_INFINITY;
        return;
      }
      view.pixels.forEach(([u, v], k) => {
        error = Math.max(error, Math.abs(got[k][0] - u), Math.abs(got[k][1] - v));
      });
    });
    return error;
  };
  const script = worst('script_pixels');
  const gltf = worst('gltf_pixels');
  const settings = out.script;
  const markersOk =
    settings.markers.length === cameras.length &&
    settings.markers.every(
      ([frame, name, camera]: [number, string, string], i: number) =>
        frame === i + 1 && name === views[i].name && camera === views[i].name,
    );
  console.log(
    [
      `${basename(path)} (${model.format}, Blender ${out.version}):`,
      `  bounds as imported vs assumed turn: ${boundsError.toExponential(2)} (radius ${bounds.radius.toPrecision(4)})`,
      `  cameras.py, worst pixel error: ${script.toExponential(2)} px`,
      `  cameras.gltf through Blender's glTF importer, worst pixel error: ${gltf.toExponential(2)} px`,
      `  resolution ${settings.resolution.join('x')}, frames ${settings.frames.join('-')}, active ${settings.camera}, output ${settings.filepath}, markers ${markersOk ? 'bound one to a camera' : 'WRONG'}`,
      `  cameras after running the script twice: ${out.cameras_after_rerun}`,
    ].join('\n'),
  );
  const ok =
    boundsError < bounds.radius * 1e-5 &&
    script < 0.01 &&
    gltf < 0.01 &&
    markersOk &&
    out.cameras_after_rerun === cameras.length;
  if (!ok) failed = true;
}
process.exit(failed ? 1 : 0);
