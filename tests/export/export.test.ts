/**
 * Every format, written and read back by its own conventions: each camera must put points of
 * the world on the same pixels as the camera it was written from.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { type Camera, cameraBasis, DEG, dot, sub } from '../../src/core/camera.ts';
import type { Vec3 } from '../../src/core/mesh.ts';
import { makeRng } from '../../src/core/rng.ts';
import { blenderAxes } from '../../src/export/blender.ts';
import { gltfAxes } from '../../src/export/gltf.ts';
import {
  EXPORTERS,
  type ExportInput,
  exporterOf,
  exportProblem,
  viewNames,
} from '../../src/export/index.ts';
import { parseCameras } from '../../src/export/json.ts';
import { nerfAxes } from '../../src/export/nerf.ts';
import { apply, type Matrix3, quaternion } from '../../src/export/pose.ts';
import { readCameraTexts } from '../../src/export/read.ts';
import type { Format } from '../../src/io/common.ts';
import { zh } from '../../src/text/zh.ts';

const W = 1920;
const H = 1080;
const ASPECT = W / H;

function perspective(position: Vec3, target: Vec3, up: Vec3 = [0, 1, 0], fovY = 40): Camera {
  return { position, target, up, fovY, aspect: ASPECT, near: 0.05, far: 500 };
}

/** Cameras that try the conventions: looking every way, straight up and down, far out. */
const CAMERAS: Camera[] = [
  perspective([3, 1, 4], [0, 0, 0]),
  perspective([0, 6, 0], [0, 0, 0]),
  perspective([0.2, -5, 0.1], [0.2, 0, 0.1], [0, 0, 1], 70),
  perspective([-2, 0.5, -3], [1, 0.2, 0.4], [0.3, 1, 0.2], 25),
  perspective([1e6 + 2, -3e5, 7e5], [1e6, -3e5 + 1, 7e5 - 0.5]),
  { ...perspective([4, -2, 1], [0, 0, 0], [0, 0, 1]), near: undefined, far: undefined },
];
const ORTHO: Camera = { ...perspective([0, 2, 5], [0, 0, 0]), orthoHalfHeight: 1.5 };

function input(cameras: Camera[], format: Format = 'glb', up: 'y' | 'z' = 'y'): ExportInput {
  const names = viewNames(cameras.length);
  return {
    views: cameras.map((camera, i) => ({ name: names[i], camera })),
    width: W,
    height: H,
    format,
    up,
    sphere: { center: [0, 0, 0], radius: 1 },
  };
}

/** Points of the world in front of a camera and within its view, and the pixels they fall on. */
function sightings(camera: Camera, seed: number): { world: Vec3; pixel: [number, number] }[] {
  const { forward, right, up } = cameraBasis(camera);
  const rng = makeRng(seed);
  const tanY = Math.tan((camera.fovY * DEG) / 2);
  const out: { world: Vec3; pixel: [number, number] }[] = [];
  for (let k = 0; k < 20; k++) {
    const depth = 0.5 + 5 * rng();
    const [sx, sy] = [2 * rng() - 1, 2 * rng() - 1];
    const half =
      camera.orthoHalfHeight === undefined
        ? [depth * tanY * camera.aspect, depth * tanY]
        : [camera.orthoHalfHeight * camera.aspect, camera.orthoHalfHeight];
    const world = [0, 1, 2].map(
      (a) =>
        camera.position[a] + forward[a] * depth + right[a] * sx * half[0] + up[a] * sy * half[1],
    ) as Vec3;
    out.push({ world, pixel: [(W / 2) * (1 + sx), (H / 2) * (1 - sy)] });
  }
  return out;
}

/** Checks a camera read back: `project` takes a point of the format's world to a pixel. */
function expectSamePixels(
  camera: Camera,
  axes: Matrix3,
  project: (world: Vec3) => [number, number],
  seed: number,
) {
  for (const { world, pixel } of sightings(camera, seed)) {
    const [u, v] = project(apply(axes, world));
    expect(Math.abs(u - pixel[0])).toBeLessThan(1e-6);
    expect(Math.abs(v - pixel[1])).toBeLessThan(1e-6);
  }
}

const file = (exporter: string, data: ExportInput, path: string) => {
  const found = exporterOf(exporter)
    ?.write(data)
    .find((f) => f.path === path);
  if (!found) throw new Error(`${exporter} wrote no ${path}`);
  return found.text;
};

function rotationOfQuaternion([w, x, y, z]: number[]): Matrix3 {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

const numbers = (line: string) => line.trim().split(/\s+/).map(Number);
const IDENTITY: Matrix3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

describe('round trips', () => {
  it('COLMAP: world to camera as a quaternion, an OpenCV camera, PINHOLE', () => {
    const data = input(CAMERAS);
    const cameras = new Map<number, number[]>();
    for (const line of file('colmap', data, 'sparse/0/cameras.txt').split('\n')) {
      if (line === '' || line.startsWith('#')) continue;
      const [id, model, ...rest] = line.split(' ');
      expect(model).toBe('PINHOLE');
      cameras.set(Number(id), rest.map(Number));
    }
    // One set of intrinsics for each field of view: 40, 70 and 25 degrees.
    expect(cameras.size).toBe(3);
    const lines = file('colmap', data, 'sparse/0/images.txt').split('\n');
    const images = lines.filter((line) => !line.startsWith('#'));
    // Two lines to an image, the second (its points) empty, and the file ends after it.
    expect(images).toHaveLength(2 * CAMERAS.length + 1);
    expect(lines.at(-1)).toBe('');
    CAMERAS.forEach((camera, i) => {
      const [imageLine, points] = [images[2 * i], images[2 * i + 1]];
      expect(points).toBe('');
      const parts = imageLine.split(' ');
      expect(parts[9]).toBe(data.views[i].name);
      const [id, qw, qx, qy, qz, tx, ty, tz, cameraId] = parts.slice(0, 9).map(Number);
      expect(id).toBe(i + 1);
      const [width, height, fx, fy, cx, cy] = cameras.get(cameraId) as number[];
      expect([width, height]).toEqual([W, H]);
      const R = rotationOfQuaternion([qw, qx, qy, qz]);
      expectSamePixels(
        camera,
        IDENTITY,
        (X) => {
          const [x, y, z] = apply(R, X).map((v, a) => v + [tx, ty, tz][a]);
          expect(z).toBeGreaterThan(0);
          return [fx * (x / z) + cx, fy * (y / z) + cy];
        },
        i,
      );
    });
    expect(file('colmap', data, 'sparse/0/points3D.txt')).toContain('Number of points: 0');
  });

  it('Bundler: R and t, a camera looking down -Z, pixels from the centre with +y up', () => {
    const data = input(CAMERAS);
    const lines = file('bundler', data, 'bundle.out').trim().split('\n');
    expect(lines[0]).toBe('# Bundle file v0.3');
    expect(numbers(lines[1])).toEqual([CAMERAS.length, 0]);
    CAMERAS.forEach((camera, i) => {
      const block = lines.slice(2 + 5 * i, 7 + 5 * i).map(numbers);
      const [f, k1, k2] = block[0];
      expect([k1, k2]).toEqual([0, 0]);
      const R = block.slice(1, 4) as Matrix3;
      const t = block[4];
      expectSamePixels(
        camera,
        IDENTITY,
        (X) => {
          const P = apply(R, X).map((v, a) => v + t[a]);
          expect(P[2]).toBeLessThan(0);
          return [W / 2 + f * (-P[0] / P[2]), H / 2 - f * (-P[1] / P[2])];
        },
        i,
      );
    });
    expect(file('bundler', data, 'list.txt').split('\n')).toEqual([
      ...data.views.map((view) => `images/${view.name}`),
      '',
    ]);
  });

  it.each(['y', 'z'] as const)('transforms.json: the model in instant-ngp, %s up', (up) => {
    // A model in millimetres, far from its origin.
    const sphere = { center: [1200, -340, 75] as Vec3, radius: 480 };
    const data = { ...input([CAMERAS[0]], 'stl', up), sphere };
    const { scale, offset } = JSON.parse(file('nerf', data, 'transforms.json'));
    // nerf_matrix_to_ngp: times scale, plus offset, then the axes in turn (x, y, z) to (y, z, x).
    const toNgp = (p: Vec3): Vec3 => {
      const [x, y, z] = apply(nerfAxes(up), p).map((v, a) => v * scale + offset[a]);
      return [y, z, x];
    };
    for (const v of toNgp(sphere.center)) expect(v).toBeCloseTo(0.5, 12);
    for (const axis of [0, 1, 2])
      for (const side of [-1, 1]) {
        const edge = [...sphere.center] as Vec3;
        edge[axis] += side * sphere.radius;
        const inCube = toNgp(edge);
        for (const v of inCube) expect(Math.abs(v - 0.5)).toBeLessThan(0.5 + 1e-12);
        expect(Math.max(...inCube.map((v) => Math.abs(v - 0.5)))).toBeCloseTo(0.5, 12);
      }
  });

  it('transforms.json: camera to world, OpenGL camera, the model turned Z up', () => {
    const cases: [Format, 'y' | 'z'][] = [
      ['glb', 'y'],
      ['obj', 'z'],
      ['stl', 'y'],
      ['ply', 'z'],
    ];
    for (const [format, up] of cases) {
      const data = input(CAMERAS, format, up);
      const doc = JSON.parse(file('nerf', data, 'transforms.json'));
      expect(doc.frames).toHaveLength(CAMERAS.length);
      CAMERAS.forEach((camera, i) => {
        const frame = doc.frames[i];
        // The fields of view differ: each frame has its own intrinsics.
        const { fl_x, fl_y, cx, cy, w, h, camera_angle_x, camera_angle_y } = frame;
        expect([w, h]).toEqual([W, H]);
        expect(camera_angle_x).toBeCloseTo(2 * Math.atan(w / 2 / fl_x), 12);
        expect(camera_angle_y).toBeCloseTo(camera.fovY * DEG, 12);
        expect(frame.file_path).toBe(`images/${data.views[i].name}`);
        const m: number[][] = frame.transform_matrix;
        expect(m[3]).toEqual([0, 0, 0, 1]);
        expectSamePixels(
          camera,
          nerfAxes(up),
          (X) => {
            const d = [0, 1, 2].map((a) => X[a] - m[a][3]);
            const [x, y, z] = [0, 1, 2].map(
              (c) => d[0] * m[0][c] + d[1] * m[1][c] + d[2] * m[2][c],
            );
            expect(z).toBeLessThan(0);
            return [cx + fl_x * (x / -z), cy - fl_y * (y / -z)];
          },
          i,
        );
      });
    }
    // A camera straight above the model, along its up axis, is at +Z, whatever the format.
    for (const [format, up] of cases) {
      const above = perspective(up === 'y' ? [0, 6, 0] : [0, 0, 6], [0, 0, 0], [1, 0, 0]);
      const doc = JSON.parse(file('nerf', input([above], format, up), 'transforms.json'));
      const m: number[][] = doc.frames[0].transform_matrix;
      expect([m[0][3], m[1][3], m[2][3]].map((v) => v + 0)).toEqual([0, 0, 6]);
    }
    // One lens for all: written once, at the top.
    const shared = JSON.parse(file('nerf', input([CAMERAS[0], CAMERAS[1]]), 'transforms.json'));
    expect(shared.fl_x).toBeCloseTo(H / 2 / Math.tan(20 * DEG), 9);
    expect(shared.frames[0].fl_x).toBeUndefined();
    expect(shared.camera_model).toBe('OPENCV');
  });

  it('glTF: camera nodes as three.js reads them, in glTF world', async () => {
    const cases: [Format, 'y' | 'z'][] = [
      ['glb', 'y'],
      ['glb', 'z'],
      ['obj', 'z'],
      ['ply', 'y'],
    ];
    for (const [format, up] of cases) {
      const cameras = [...CAMERAS, ORTHO];
      const data = input(cameras, format, up);
      const text = file('gltf', data, 'cameras.gltf');
      const gltf = await new GLTFLoader().parseAsync(text, '');
      expect(gltf.cameras).toHaveLength(cameras.length);
      cameras.forEach((camera, i) => {
        const three = gltf.scene.getObjectByName(data.views[i].name.replace('.png', ''));
        if (!three || !('isCamera' in three)) throw new Error(`no camera ${i}`);
        three.updateMatrixWorld(true);
        expectSamePixels(
          camera,
          gltfAxes(data),
          (X) => {
            const ndc = new Vector3(...X).project(three as never);
            return [((ndc.x + 1) / 2) * W, ((1 - ndc.y) / 2) * H];
          },
          i,
        );
      });
    }
  });

  it('Blender: the matrix_world and lens of each camera as Blender takes them', () => {
    for (const format of ['glb', 'obj', 'stl', 'ply'] as const) {
      const cameras = [...CAMERAS, ORTHO];
      const data = input(cameras, format);
      const script = file('blender', data, 'cameras.py');
      const table = /\nVIEWS = \[\n([\s\S]*?)\n\]\n/.exec(script)?.[1] as string;
      const views = JSON.parse(`[${table.replace(/,$/gm, ',').replace(/,\s*$/, '')}]`);
      const sensor = Number(/\nSENSOR_HEIGHT = (\S+)/.exec(script)?.[1]);
      expect(Number(/\nWIDTH = (\d+)/.exec(script)?.[1])).toBe(W);
      expect(Number(/\nHEIGHT = (\d+)/.exec(script)?.[1])).toBe(H);
      expect(views).toHaveLength(cameras.length);
      cameras.forEach((camera, i) => {
        const [name, kind, size, near, far, m] = views[i];
        expect(name).toBe(data.views[i].name.replace('.png', ''));
        expect(near).toBeGreaterThan(0);
        expect(far).toBeGreaterThan(near);
        // Sensor fitted vertically: the lens gives the vertical field of view, the resolution
        // the horizontal; ortho_scale is the height of the view.
        const tanY = kind === 'PERSP' ? sensor / 2 / size : 0;
        expectSamePixels(
          camera,
          blenderAxes(format),
          (X) => {
            const d = [0, 1, 2].map((a) => X[a] - m[a][3]);
            const [x, y, z] = [0, 1, 2].map(
              (c) => d[0] * m[0][c] + d[1] * m[1][c] + d[2] * m[2][c],
            );
            expect(z).toBeLessThan(0);
            const [hx, hy] =
              kind === 'PERSP'
                ? [-z * tanY * (W / H), -z * tanY]
                : [(size / 2) * (W / H), size / 2];
            return [(W / 2) * (1 + x / hx), (H / 2) * (1 - y / hy)];
          },
          i,
        );
      });
      expect(script).toContain('render.filepath = "//images/view_###"');
    }
  });

  it('own JSON: read back by --cameras as the same cameras', () => {
    const cameras = [...CAMERAS, ORTHO];
    const text = file('json', input(cameras), 'cameras.json');
    const back = parseCameras(JSON.parse(text), {
      position: [0, 0, 0],
      target: [1, 0, 0],
      up: [0, 0, 1],
      fovY: 10,
      aspect: 1,
    });
    back.forEach((camera, i) => {
      const original = cameras[i];
      expect(camera.position).toEqual(original.position);
      expect(camera.target).toEqual(original.target);
      expect(camera.fovY).toBe(original.fovY);
      expect(camera.aspect).toBe(original.aspect);
      expect(camera.near).toBe(original.near);
      expect(camera.far).toBe(original.far);
      if (original.orthoHalfHeight === undefined) expect(camera.orthoHalfHeight).toBeUndefined();
      else expect(camera.orthoHalfHeight).toBeCloseTo(original.orthoHalfHeight, 12);
      expectSamePixels(
        original,
        IDENTITY,
        (X) => {
          const { forward, right, up } = cameraBasis(camera);
          const d = sub(X, camera.position);
          const [x, y, z] = [dot(d, right), dot(d, up), dot(d, forward)];
          const half =
            camera.orthoHalfHeight === undefined
              ? z * Math.tan((camera.fovY * DEG) / 2)
              : camera.orthoHalfHeight;
          return [(W / 2) * (1 + x / (half * camera.aspect)), (H / 2) * (1 - y / half)];
        },
        i,
      );
    });
  });
});

describe('cameras of other tools', () => {
  const defaults = { ...perspective([0, 0, 0], [0, 0, 0]), upAxis: 'y' as const };
  const texts = (exporter: string, data: ExportInput, ...paths: string[]) =>
    paths.map((path) => ({ name: path, text: file(exporter, data, path) }));
  const expectSameCameras = (found: Camera[]) => {
    expect(found).toHaveLength(CAMERAS.length);
    found.forEach((camera, i) => {
      const there = CAMERAS[i];
      const size = Math.max(1, ...there.position.map(Math.abs));
      for (const k of [0, 1, 2])
        expect(Math.abs(camera.position[k] - there.position[k])).toBeLessThan(1e-9 * size);
      expect(camera.fovY).toBeCloseTo(there.fovY, 9);
      expect(camera.aspect).toBeCloseTo(there.aspect, 9);
      const [a, b] = [cameraBasis(camera), cameraBasis(there)];
      for (const axis of ['forward', 'right', 'up'] as const)
        expect(dot(a[axis], b[axis])).toBeCloseTo(1, 9);
    });
  };

  it.each(['y', 'z'] as const)('reads transforms.json back, %s up', (upAxis) => {
    const given = texts('nerf', input(CAMERAS, 'glb', upAxis), 'transforms.json');
    const read = readCameraTexts(given, { ...defaults, upAxis });
    expectSameCameras(read.cameras);
    expect(read).toMatchObject({ remarks: [], model: null });
  });

  it('reads COLMAP back, in either order, and tells of the lens', () => {
    const given = texts('colmap', input(CAMERAS), 'sparse/0/images.txt', 'sparse/0/cameras.txt');
    expectSameCameras(readCameraTexts(given, defaults).cameras);
    // A picture with points, a lens that distorts, its centre off, and line ends of Windows.
    const lens = '7 OPENCV 1000 800 900 900 560 400 0.1 0 0 0';
    const seen = '1 1 0 0 0 0 0 5 7 a b.jpg\r\n10 20 3 30 40 -1\r\n';
    const read = readCameraTexts(
      [
        { name: 'cameras.txt', text: `# a\r\n${lens}\r\n` },
        { name: 'images.txt', text: `# b\r\n${seen}` },
      ],
      defaults,
    );
    expect(read.cameras).toHaveLength(1);
    expect(read.cameras[0].position[2]).toBe(-5);
    expect(read.cameras[0].target).toEqual([0, 0, 0]);
    expect(read.remarks).toEqual(['镜头畸变未计入', '主点不在画面中心，按居中计算']);
  });

  it('reads angles of view, and focal lengths of each frame', () => {
    const transform_matrix = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 4],
      [0, 0, 0, 1],
    ];
    const read = (more: object, frame: object = {}) =>
      readCameraTexts(
        [
          {
            name: 't.json',
            text: JSON.stringify({ ...more, frames: [{ transform_matrix, ...frame }] }),
          },
        ],
        { ...defaults, upAxis: 'z' },
      ).cameras[0];
    // The original NeRF: one angle across, pictures of unknown size.
    const square = read({ camera_angle_x: 60 * DEG, w: 800, h: 800 });
    expect(square).toMatchObject({ position: [0, 0, 4], target: [0, 0, 0], up: [0, 1, 0] });
    expect(square.fovY).toBeCloseTo(60, 9);
    expect(read({}, { fl_x: 400, w: 800, h: 600 }).aspect).toBeCloseTo(4 / 3, 9);
  });

  it.each([
    ['no camera file', [{ name: 'images.txt', text: '' }], '缺少 cameras.txt'],
    [
      'two files',
      [
        { name: 'a.json', text: '{}' },
        { name: 'b.json', text: '{}' },
      ],
      '一个 JSON',
    ],
    ['binary', [{ name: 'images.bin', text: '' }], '.bin 不支持'],
    ['not JSON', [{ name: 'a.json', text: '{' }], '不是合法的 JSON'],
    ['no frames', [{ name: 'a.json', text: '{"frames":[]}' }], '没有相机'],
    [
      'no lens',
      [
        {
          name: 'a.json',
          text: `{"frames":[{"transform_matrix":${JSON.stringify([
            [1, 0, 0, 0],
            [0, 1, 0, 0],
            [0, 0, 1, 0],
          ])}}]}`,
        },
      ],
      '缺少 fl_x',
    ],
    [
      'a fisheye',
      [
        { name: 'cameras.txt', text: '1 OPENCV_FISHEYE 1 1 1 1 1 1' },
        { name: 'images.txt', text: '' },
      ],
      '不支持 OPENCV_FISHEYE',
    ],
  ])('says what is wrong: %s', (_, files, message) => {
    expect(() => readCameraTexts(files, defaults)).toThrow(message);
  });

  it('writes the points it is given for COLMAP, to a millionth of the radius', () => {
    const points = [1 / 3, 0, -2, 1234.56789, 1e-9, 5];
    const data = {
      ...input([CAMERAS[0]]),
      points,
      sphere: { center: [0, 0, 0] as Vec3, radius: 480 },
    };
    const lines = file('colmap', data, 'sparse/0/points3D.txt').split('\n');
    expect(lines[2]).toBe('# Number of points: 2, mean track length: 0');
    expect(lines.slice(3)).toEqual([
      '1 0.3333 0.0000 -2.0000 128 128 128 0',
      '2 1234.5679 0.0000 5.0000 128 128 128 0',
      '',
    ]);
  });
});

describe('the conventions themselves', () => {
  it('quaternions agree with three.js, w first, w not negative', () => {
    const rng = makeRng(9);
    for (let k = 0; k < 200; k++) {
      const q = new Quaternion(rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
      if (k % 50 === 0) q.set(1, 0, 0, 0); // 180 degrees about X: w is 0
      const e = new Matrix4().makeRotationFromQuaternion(q).elements;
      const m: Matrix3 = [
        [e[0], e[4], e[8]],
        [e[1], e[5], e[9]],
        [e[2], e[6], e[10]],
      ];
      const [w, x, y, z] = quaternion(m);
      const sign = q.w < 0 || (q.w === 0 && q.x < 0) ? -1 : 1;
      expect(w).toBeGreaterThanOrEqual(0);
      for (const [a, b] of [
        [w, q.w],
        [x, q.x],
        [y, q.y],
        [z, q.z],
      ])
        expect(a).toBeCloseTo(sign * b, 12);
    }
  });

  it('the same cameras give the same files', () => {
    for (const exporter of EXPORTERS) {
      const data = input([...CAMERAS, ORTHO]);
      if (exportProblem(exporter, data)) continue;
      expect(exporter.write(data)).toEqual(exporter.write(input([...CAMERAS, ORTHO])));
    }
  });

  it('what a format cannot hold is said, by camera', () => {
    const withOrtho = input([CAMERAS[0], ORTHO]);
    const problems = Object.fromEntries(
      EXPORTERS.map((exporter) => [exporter.id, exportProblem(exporter, withOrtho)]),
    );
    expect(problems).toEqual({
      blender: null,
      colmap: '第 2 个相机是正交相机，COLMAP 只有透视相机',
      nerf: '第 2 个相机是正交相机，transforms.json 只有透视相机',
      gltf: null,
      bundler: '第 2 个相机是正交相机，Bundler 只有透视相机',
      json: null,
    });
    const square = input([CAMERAS[0], { ...CAMERAS[1], aspect: 1 }]);
    expect(exportProblem(exporterOf('bundler') as never, square)).toBe(
      '第 2 个相机的宽高比和图像尺寸 1920x1080 不同，Bundler 的相机共用一个图像尺寸',
    );
    expect(exportProblem(exporterOf('colmap') as never, square)).toBeNull();
  });

  it('the tools a format is said to be read by take these files', () => {
    // RealityScan opens Bundler files only when the pictures are JPEGs named by number
    // (00001.jpg); ours are view_001.png. It opens COLMAP's text model, and Metashape imports
    // Bundler files.
    expect(viewNames(1)).toEqual(['view_001.png']);
    expect(zh.formats.bundler).toBe('Bundler v0.3（bundle.out + list.txt，Metashape 可导入）');
    expect(zh.formats.colmap).toBe('COLMAP 文本模型（sparse/0/*.txt，RealityScan 可导入）');
  });

  it('picture names', () => {
    expect(viewNames(2)).toEqual(['view_001.png', 'view_002.png']);
    expect(viewNames(1000).at(-1)).toBe('view_1000.png');
    expect(viewNames(1000)[0]).toBe('view_0001.png');
  });
});
