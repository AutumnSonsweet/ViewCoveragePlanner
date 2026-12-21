/** The command line as it is used: files in, files and a status out. */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Document } from '../../src/app/document.ts';
import { run } from '../../src/cli/run.ts';
import { mergeMeshes } from '../../src/core/mesh.ts';
import { toGlb, toGlbWithMaterials, toGltfWithFile, toObj, toStlBinary } from '../helpers/files.ts';
import { box, icosphere, nestedBoxes, room } from '../helpers/shapes.ts';

let folder: string;
const small = ['--candidates', '200', '--samples', '4000', '--check-samples', '8000'];

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'vcp-test-'));
  writeFileSync(join(folder, 'boxes.obj'), toObj(nestedBoxes(4)));
  writeFileSync(join(folder, 'room.obj'), toObj(room()));
  // A box in a glass case; the case's 48 triangles come first.
  const glass = { extensions: { KHR_materials_transmission: { transmissionFactor: 1 } } };
  writeFileSync(
    join(folder, 'showcase.glb'),
    toGlbWithMaterials(mergeMeshes([box(2, [0, 0, 0], 2), box(1)]), [48, 12], [glass, {}]),
  );
  writeFileSync(
    join(folder, 'all-glass.glb'),
    toGlbWithMaterials(box(1), [12], [{ alphaMode: 'BLEND' }]),
  );
  writeFileSync(join(folder, 'sphere.glb'), toGlb(icosphere(3)));
  const inward = box(1);
  for (let i = 0; i < inward.indices.length; i += 3)
    [inward.indices[i + 1], inward.indices[i + 2]] = [inward.indices[i + 2], inward.indices[i + 1]];
  writeFileSync(join(folder, 'inward.obj'), toObj(inward));
  writeFileSync(join(folder, 'empty.obj'), '');
  writeFileSync(join(folder, 'stl-inside.obj'), toStlBinary(box(1)));
  writeFileSync(join(folder, 'picture.glb'), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
  writeFileSync(join(folder, 'flat.obj'), 'v 0 0 0\nv 1 1 1\nv 2 2 2\nf 1 2 3\n');
  const { gltf, bin } = toGltfWithFile(box(1), 'cube.bin');
  writeFileSync(join(folder, 'cube.gltf'), gltf);
  writeFileSync(join(folder, 'cube.bin'), bin);
  writeFileSync(join(folder, 'orphan.gltf'), toGltfWithFile(box(1), 'gone.bin').gltf);
  writeFileSync(join(folder, 'escape.gltf'), toGltfWithFile(box(1), '../cube.bin').gltf);
  mkdirSync(join(folder, 'a-folder.obj'));
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Runs the command line in the test folder. */
async function vcp(...args: string[]) {
  let stdout = '';
  let stderr = '';
  const status = await run(args, {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
    cwd: folder,
    language: 'zh',
  });
  return { status, stdout, stderr };
}

const read = (name: string) => readFileSync(join(folder, name), 'utf8');
const document = (name: string): Document => JSON.parse(read(name));

describe('plan', () => {
  it('writes the cameras and the report, and says where', async () => {
    const { status, stdout, stderr } = await vcp(
      'plan',
      'boxes.obj',
      '--views',
      '6',
      '--exact',
      ...small,
    );
    expect(status).toBe(0);
    expect(stdout).toContain('相机: 6');
    expect(stdout).toContain('相机文件: boxes.vcp.json');
    expect(stderr).toContain('独立采样验证');
    const doc = document('boxes.vcp.json');
    expect(doc.format).toBe('view-coverage-planner/1');
    // Two views cover a box; the other four are second looks.
    expect(doc.cameras.map((c) => c.source)).toEqual([
      'planned',
      'planned',
      'extra',
      'extra',
      'extra',
      'extra',
    ]);
    expect(doc.result.ran_out_at).toBe(2);
    expect(doc.result.coverage.all.coverage).toBeCloseTo(0.8, 1);
    expect(doc.result.coverage.exterior.coverage).toBeGreaterThan(0.97);
    expect(doc.result.missed.sealed.share).toBeCloseTo(0.2, 1);
    expect(doc.model.inspection).toMatchObject({ triangles: 384, components: 2, watertight: true });
    const report = read('boxes.vcp.md');
    expect(report).toContain('找到的方案：6 台相机');
    expect(report).toContain('封闭在内部');
    expect(report).not.toMatch(/最优|最佳/);
  });

  it('gives the same files for the same input and seed, on any number of threads', async () => {
    const args = ['plan', 'sphere.glb', '--views', '5', '--seed', '7', ...small];
    await vcp(...args, '-o', 'a.json', '--report', 'a.md', '--threads', '1');
    await vcp(...args, '-o', 'b.json', '--report', 'b.md', '--threads', '3');
    await vcp(...args, '-o', 'c.json', '--report', 'c.md', '--threads', '3', '--seed', '8');
    expect(read('b.json')).toBe(read('a.json'));
    expect(read('b.md')).toBe(read('a.md'));
    expect(read('c.json')).not.toBe(read('a.json'));
  });

  it('the cameras written are the cameras planned: scoring them gives the same count', async () => {
    await vcp('plan', 'sphere.glb', '--views', '4', ...small, '-o', 'four.json', '-q');
    const scored = await vcp(
      'evaluate',
      'sphere.glb',
      '--cameras',
      'four.json',
      ...small,
      '-o',
      'scored.json',
    );
    expect(scored.status).toBe(0);
    const [planned, again] = [document('four.json'), document('scored.json')];
    expect(again.result.coverage.all.covered_area).toBe(planned.result.coverage.all.covered_area);
    expect(again.cameras.map((c) => c.source)).toEqual(Array(4).fill('given'));
    expect(again.cameras.map((c) => c.position)).toEqual(planned.cameras.map((c) => c.position));
    again.cameras.forEach((camera, i) => {
      camera.camera_to_world.flat().forEach((value, k) => {
        expect(value).toBeCloseTo(planned.cameras[i].camera_to_world.flat()[k], 9);
      });
    });
    expect(again.result.comparison?.views).toBe(4);
    expect(scored.stdout).toContain('另选 4 台');
    expect(read('sphere.vcp.md')).toContain('给定的 4 台相机');
    // And planning on from them keeps them.
    await vcp(
      'plan',
      'sphere.glb',
      '--views',
      '6',
      '--exact',
      '--cameras',
      'four.json',
      ...small,
      '-o',
      'six.json',
    );
    const six = document('six.json');
    expect(six.cameras.map((c) => c.source).slice(0, 5)).toEqual([
      'given',
      'given',
      'given',
      'given',
      'planned',
    ]);
    expect(six.cameras).toHaveLength(6);
    expect(six.cameras.slice(0, 4).map((c) => c.position)).toEqual(
      planned.cameras.map((c) => c.position),
    );
  });

  it('a coverage to reach, reached and not', async () => {
    const reached = await vcp('plan', 'boxes.obj', '--coverage', '95', ...small);
    expect(reached.stdout).toContain('目标: 95.00%，已达到');
    const not = await vcp(
      'plan',
      'boxes.obj',
      '--coverage',
      '95',
      '--of',
      'all',
      '--max-views',
      '10',
      ...small,
    );
    expect(not.status).toBe(0);
    expect(not.stdout).toContain('未达到');
    expect(document('boxes.vcp.json').result.target).toEqual({
      coverage: 0.95,
      of: 'all',
      reached: false,
    });
    expect(read('boxes.vcp.md')).toContain('未达到目标');
  });

  it('limits, an orthographic camera, a lens in millimetres, options from a file', async () => {
    writeFileSync(
      join(folder, 'options.json'),
      JSON.stringify({ views: 3, elevation: '0:45', ortho: true, up: 'z' }),
    );
    const { status } = await vcp(
      'plan',
      'sphere.glb',
      '--config',
      'options.json',
      '--azimuth',
      '-90:90',
      ...small,
    );
    expect(status).toBe(0);
    const doc = document('sphere.vcp.json');
    expect(doc.cameras).toHaveLength(3);
    for (const camera of doc.cameras) {
      expect(camera.projection).toBe('orthographic');
      expect(camera.ortho_scale).toBeCloseTo(2.1, 1);
      expect(camera.elevation).toBeGreaterThanOrEqual(-1e-9);
      expect(camera.elevation).toBeLessThanOrEqual(45 + 1e-9);
      expect(Math.abs(camera.azimuth)).toBeLessThanOrEqual(90 + 1e-9);
      expect(camera.up[2]).toBeGreaterThan(0);
    }
    await vcp(
      'plan',
      'sphere.glb',
      '--views',
      '2',
      '--lens',
      '50',
      '--resolution',
      '1920x1080',
      ...small,
    );
    const lens = document('sphere.vcp.json').cameras[0];
    // Blender: 50 mm on a 36 mm sensor is 39.6 degrees across, 22.9 up and down.
    expect(lens.fov_y).toBeCloseTo(22.9, 1);
    expect(lens.fx).toBeCloseTo((50 / 36) * 1920, 3);
    expect([lens.cx, lens.cy]).toEqual([960, 540]);
  });

  it('a .gltf with its buffer beside it; a model named as something it is not', async () => {
    expect((await vcp('plan', 'cube.gltf', '--views', '2', ...small)).status).toBe(0);
    const other = await vcp('plan', 'stl-inside.obj', '--views', '2', ...small);
    expect(other.status).toBe(0);
    expect(read('stl-inside.vcp.md')).toContain('扩展名是 .obj，内容是 STL，按内容读取');
  });
});

describe('what cannot be done is said, with a status', () => {
  it.each([
    [['plan', 'missing.obj'], 'missing.obj: 文件不存在'],
    [['plan', 'a-folder.obj'], '是目录，不是文件'],
    [['plan', 'empty.obj'], 'empty.obj: 空文件'],
    [['plan', 'picture.glb'], '内容不是 .glb，也不是其他支持的格式'],
    [['plan', 'options.json'], '不支持的格式 .json'],
    [['plan', 'flat.obj'], '所有面的面积都是零'],
    [['plan', 'orphan.gltf'], '找不到它引用的文件 gone.bin'],
    [['plan', 'escape.gltf'], '找不到它引用的文件 ../cube.bin'],
    [['plan', 'boxes.obj', '--max-size', '0.001'], '超过上限'],
    [['plan', 'boxes.obj', '--distance', '0.5', '--no-frame-all'], '包围球以内'],
    [['plan', 'boxes.obj', '--candidates', '100000', '--samples', '10000000'], '超过 2 GB'],
    [['plan', 'all-glass.glb', '--transparent', 'ignore'], '都是透明材质'],
    [
      ['plan', 'boxes.obj', '-o', 'a-folder.obj', ...small],
      'a-folder.obj: 无法写入：是目录，不是文件',
    ],
    [['plan', 'boxes.obj', '--distance', '2.5'], '不够拍全整个模型'],
    [['plan', 'boxes.obj', '--views', '2', '--cameras', 'four.json'], '--views 小于'],
    [['evaluate', 'boxes.obj', '--cameras', 'boxes.obj'], '不是合法的 JSON'],
    [['evaluate', 'boxes.obj', '--cameras', 'options.json'], '没有 cameras 数组'],
    [
      ['evaluate', 'boxes.obj', '--cameras', 'bad-cameras.json'],
      '第 2 个相机: position 和 target 重合',
    ],
  ])('%j', async (args, message) => {
    writeFileSync(
      join(folder, 'bad-cameras.json'),
      JSON.stringify([
        { position: [3, 0, 0], target: [0, 0, 0] },
        { position: [1, 1, 1], target: [1, 1, 1] },
      ]),
    );
    const { status, stderr, stdout } = await vcp(...args, '-q');
    expect(stderr).toContain(message);
    expect(stderr.startsWith('vcp: ')).toBe(true);
    expect(stderr.trim().split('\n')).toHaveLength(1);
    expect(stdout).toBe('');
    expect(status).toBe(1);
  });

  it.each([
    [[], undefined],
    [['fly', 'boxes.obj'], '未知命令 fly'],
    [['plan'], '缺少模型文件'],
    [['plan', 'boxes.obj', 'more.obj'], '多余的参数 more.obj'],
    [['plan', 'boxes.obj', '--wings'], '未知选项 --wings'],
    [['plan', 'boxes.obj', '--views'], '选项 --views 缺少值'],
    [['plan', 'boxes.obj', '--views', '--quiet'], '选项 --views 缺少值'],
    [['plan', 'boxes.obj', '--quiet=yes'], '选项 --quiet 不带值'],
    [['inspect', 'boxes.obj', '--views', '3'], '--views 不用于 inspect'],
    [['plan', 'boxes.obj', '--min-density', '-1'], '应为不小于 0 的数'],
    [['plan', 'boxes.obj', '--views', '0'], '--views 0: 应为 1 到 1000 之间的整数'],
    [['plan', 'boxes.obj', '--views', '2.5'], '整数'],
    [['plan', 'boxes.obj', '--views', '12abc'], '整数'],
    [['plan', 'boxes.obj', '--views', '3', '--coverage', '90'], '只能给一个'],
    [['plan', 'boxes.obj', '--coverage', '0.95'], '应为百分数'],
    [['plan', 'boxes.obj', '--of', 'all'], '要和 --coverage 一起给'],
    [['plan', 'boxes.obj', '--elevation', '60:10'], '应为 MIN:MAX'],
    [['plan', 'boxes.obj', '--elevation', '-100:10'], '应在 -90 到 90 之间'],
    [['plan', 'boxes.obj', '--azimuth', '0:720'], '不超过 360 度'],
    [['plan', 'boxes.obj', '--fov', '200'], '--fov 200'],
    [['plan', 'boxes.obj', '--fov', '40', '--lens', '50'], '只能给一个'],
    [['plan', 'boxes.obj', '--resolution', '1024'], '应为 宽x高'],
    [['plan', 'boxes.obj', '--sides', 'inside'], '应为 front、either、both 之一'],
    [['plan', 'boxes.obj', '--up', 'x'], '应为 y、z 之一'],
    [['plan', 'boxes.obj', '--aim', '1,2'], '应为 X,Y,Z'],
    [['plan', 'boxes.obj', '--config', 'missing.json'], '--config missing.json: 文件不存在'],
    [['plan', 'boxes.obj', '--config', 'boxes.obj'], '不是合法的 JSON'],
    [['evaluate', 'boxes.obj'], 'evaluate 需要 --cameras FILE'],
    [['evaluate', 'boxes.obj', '--cameras', 'four.json', '--views', '3'], '--views 只用于 plan'],
    [
      ['plan', 'boxes.obj', '--preset', 'free', '--elevation', '0:60'],
      '--elevation 不用于 --preset free',
    ],
    [
      ['plan', 'boxes.obj', '--preset', 'free', '--distance', '9'],
      '--distance 不用于 --preset free',
    ],
    [['plan', 'boxes.obj', '--preset', 'drone'], '应为 orbit、turntable、free 之一'],
    [['plan', 'boxes.obj', '--transparent', 'see'], '应为 opaque、ignore 之一'],
    [
      ['plan', 'boxes.obj', '--export', 'fbx'],
      '--export fbx: 应为 blender、colmap、nerf、gltf、bundler、json 中的一个或几个',
    ],
    [['plan', 'boxes.obj', '--export', ','], '--export: 缺少格式'],
    [['plan', 'boxes.obj', '--export-dir', 'out'], '--export-dir 要和 --export 一起给'],
    [['plan', 'boxes.obj', '--ortho', '--export', 'gltf,colmap'], '--export colmap 不支持正交相机'],
    [['inspect', 'boxes.obj', '--export', 'json'], '--export 不用于 inspect'],
    [['plan', 'boxes.obj', '--views', '2', '--min-views', '3'], '--min-views 3 大于 --views 2'],
    [
      ['plan', 'boxes.obj', '--coverage', '90', '--max-views', '2', '--min-views', '3'],
      '--min-views 3 大于 --max-views 2',
    ],
    [['plan', 'boxes.obj', '--min-views', '0'], '--min-views 0: 应为 1 到 100 之间的整数'],
    [['plan', 'boxes.obj', '--progress', 'xml'], '--progress xml: 应为 text、json 之一'],
    [['plan', 'boxes.obj', '-q', '--progress', 'json'], '--progress 和 --quiet 只能给一个'],
    [['inspect', 'boxes.obj', '--transparent', 'ignore'], '--transparent 不用于 inspect'],
  ])('%j is a usage error', async (args, message) => {
    const { status, stderr, stdout } = await vcp(...args);
    if (message === undefined) {
      expect(status).toBe(0);
      expect(stdout).toContain('用法: node src/cli/main.ts');
      return;
    }
    expect(status).toBe(2);
    expect(stderr).toContain(`vcp: `);
    expect(stderr).toContain(message);
    expect(stdout).toBe('');
  });

  it('a negative number after an option is its value', async () => {
    const { status } = await vcp(
      'plan',
      'sphere.glb',
      '--views',
      '2',
      '--elevation',
      '-30:30',
      ...small,
    );
    expect(status).toBe(0);
    expect(document('sphere.vcp.json').settings.elevation).toEqual([-30, 30]);
  });
});

describe('progress', () => {
  it('--progress json: one object to a line, each step with its time', async () => {
    const { status, stderr } = await vcp(
      'plan',
      'sphere.glb',
      '--views',
      '3',
      '--progress',
      'json',
      ...small,
      '-o',
      'progress.json',
    );
    expect(status).toBe(0);
    const events = stderr
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const ended = events.filter((e) => 'seconds' in e).map((e) => e.step);
    expect(ended).toEqual([
      'read',
      'prepare',
      'sampling',
      'visibility',
      'searching',
      'selecting',
      'verifying',
      'accounting',
    ]);
    for (const e of events) {
      expect(Object.keys(e).sort()).toEqual(
        'seconds' in e ? ['seconds', 'step'] : ['done', 'step', 'total'],
      );
    }
    const visibility = events.filter((e) => e.step === 'visibility' && 'done' in e);
    expect(visibility.length).toBeGreaterThan(0);
    expect(visibility.at(-1)).toMatchObject({ done: visibility.at(-1).total });
  });
});

describe('overlap', () => {
  it('--min-views: chosen for, reported, and checked against the cameras given', async () => {
    const { status, stdout } = await vcp(
      'plan',
      'boxes.obj',
      '--views',
      '8',
      '--min-views',
      '2',
      ...small,
      '-o',
      'twice.json',
      '--report',
      'twice.md',
    );
    expect(status).toBe(0);
    expect(stdout).toMatch(/覆盖率（外表面，至少 2 台）: \d+\.\d\d%/);
    const doc = document('twice.json');
    expect(doc.settings.min_views).toBe(2);
    expect(doc.result.min_views?.views).toBe(2);
    expect(doc.result.overlap).toHaveLength(10);
    expect(doc.result.overlap[0].share).toBeCloseTo(doc.result.coverage.exterior.coverage, 12);
    expect(doc.result.min_views?.coverage.exterior.coverage).toBeCloseTo(
      doc.result.overlap[1].share,
      12,
    );
    expect(doc.curve.every((point) => point.coverage_min_views !== undefined)).toBe(true);
    const report = read('twice.md');
    expect(report).toContain('## 重叠度');
    expect(report).toContain('| **≥ 2** |');
    expect(report).toContain('| 重叠度要求 | 每处至少 2 台相机 |');
    expect(report).toContain('| 相机数 | 外表面覆盖率 | 至少 2 台拍到 |');

    const scored = await vcp(
      'evaluate',
      'boxes.obj',
      '--cameras',
      'twice.json',
      '--min-views',
      '9',
      ...small,
    );
    expect(scored.status).toBe(1);
    expect(scored.stderr).toContain('--min-views 9 大于 twice.json 里的相机数');
  });
});

it('ends quietly when nobody reads on, with every file written', async () => {
  const entry = resolve(import.meta.dirname, '../../src/cli/main.ts');
  const args = ['plan', 'sphere.glb', '--views', '2', '--export', 'json', '--export-dir', 'piped'];
  const child = spawn(process.execPath, [entry, ...args, '-q', ...small], { cwd: folder });
  // As `head` does once it has its lines.
  child.stdout.destroy();
  let said = '';
  child.stderr.on('data', (text) => {
    said += text;
  });
  const status = await new Promise((done) => child.on('close', done));
  expect([status, said]).toEqual([0, '']);
  expect(existsSync(join(folder, 'piped/cameras.json'))).toBe(true);
});

describe('export', () => {
  it('writes the formats asked for into one folder, and its own reads back', async () => {
    const all = 'blender,colmap,nerf,gltf,bundler,json';
    const planned = await vcp('plan', 'sphere.glb', '--views', '3', '--export', all, ...small);
    expect(planned.status).toBe(0);
    expect(planned.stdout).toContain(
      '导出: sphere.vcp（blender、colmap、nerf、gltf、bundler、json）',
    );
    for (const file of [
      'cameras.py',
      'sparse/0/cameras.txt',
      'sparse/0/images.txt',
      'sparse/0/points3D.txt',
      'transforms.json',
      'cameras.gltf',
      'bundle.out',
      'list.txt',
      'cameras.json',
    ])
      expect(existsSync(join(folder, 'sphere.vcp', file))).toBe(true);
    // Points of the surface: of a sphere of radius 1.
    const cloud = read('sphere.vcp/sparse/0/points3D.txt')
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'));
    expect(cloud.length).toBeGreaterThan(500);
    for (const line of cloud) {
      const [, x, y, z] = line.split(' ').map(Number);
      expect(Math.abs(Math.hypot(x, y, z) - 1)).toBeLessThan(0.02);
    }
    // Every format that can be read gives the same cameras, and so the same coverage.
    const found = [];
    for (const cameras of ['sphere.vcp.json', 'cameras.json', 'transforms.json', 'sparse/0']) {
      const path = cameras === 'sphere.vcp.json' ? cameras : `sphere.vcp/${cameras}`;
      const { stderr } = await vcp(
        'evaluate',
        'sphere.glb',
        '-q',
        '--cameras',
        path,
        '--no-compare',
        ...small,
        '-o',
        'read.json',
      );
      expect(stderr).toBe('');
      found.push(document('read.json').result.coverage.exterior.covered_area);
    }
    expect(new Set(found).size).toBe(1);
    const other = await vcp(
      'evaluate',
      'boxes.obj',
      '--cameras',
      'sphere.vcp/cameras.json',
      '--no-compare',
      ...small,
      '-o',
      'other.json',
    );
    expect(other.stderr).toContain('与当前模型的大小或位置不同');

    const scored = await vcp(
      'evaluate',
      'sphere.glb',
      '--cameras',
      'sphere.vcp/cameras.json',
      '--no-compare',
      '--export',
      'gltf',
      '--export-dir',
      'scored',
      ...small,
      '-o',
      'scored.json',
    );
    expect(scored.status).toBe(0);
    expect(scored.stdout).toContain('导出: scored（gltf）');
    expect(document('scored.json').result.coverage.all.covered_area).toBe(
      document('sphere.vcp.json').result.coverage.all.covered_area,
    );
  });

  it('cameras a format cannot hold: the plan is kept, the export refused', async () => {
    writeFileSync(
      join(folder, 'ortho.json'),
      JSON.stringify([{ position: [0, 0, 4], target: [0, 0, 0], ortho_scale: 3 }]),
    );
    const { status, stdout, stderr } = await vcp(
      'evaluate',
      'sphere.glb',
      '--cameras',
      'ortho.json',
      '--no-compare',
      '--export',
      'json,bundler',
      '--export-dir',
      'refused',
      ...small,
      '-o',
      'ortho-scored.json',
    );
    expect(status).toBe(1);
    expect(stdout).toContain('相机文件: ortho-scored.json');
    expect(stderr.split('\n').at(-2)).toBe(
      'vcp: --export bundler: 第 1 个相机是正交相机，Bundler 只有透视相机',
    );
    expect(existsSync(join(folder, 'refused'))).toBe(false);
  });

  it('no cameras, nothing exported, said so', async () => {
    const { status, stdout } = await vcp(
      'plan',
      'sphere.glb',
      '--min-density',
      '1e9',
      '--export',
      'colmap',
      '--export-dir',
      'none',
      ...small,
      '-o',
      'none.json',
    );
    expect(status).toBe(0);
    expect(document('none.json').result.views).toBe(0);
    expect(stdout).toContain('导出: 没有相机，没有写出');
    expect(existsSync(join(folder, 'none'))).toBe(false);
  });
});

describe('results that need saying', () => {
  it('transparent materials: how they were taken, and how many faces', async () => {
    const opaque = await vcp('plan', 'showcase.glb', '--views', '6', ...small);
    expect(opaque.status).toBe(0);
    expect(opaque.stdout).toContain('透明材质: 48 面，视为不透明');
    const seen = document('showcase.vcp.json');
    expect(seen.settings.transparent).toBe('opaque');
    expect(seen.model.inspection.transparent_faces).toBe(48);
    expect(seen.model.inspection.transparent_area).toBeCloseTo(24);
    expect(seen.result.missed.sealed.area).toBeCloseTo(6, 0);
    expect(read('showcase.vcp.md')).toContain('| 透明材质 | 视为不透明 |');
    expect(read('showcase.vcp.md')).toContain(
      '48 个面用了透明、镂空或透射材质，面积 24.00，视为不透明：照常遮挡，也照常要拍；--transparent ignore 忽略它们。',
    );

    const ignored = await vcp(
      'plan',
      'showcase.glb',
      '--views',
      '6',
      '--transparent',
      'ignore',
      '-o',
      'ignored.json',
      '--report',
      'ignored.md',
      ...small,
    );
    expect(ignored.stdout).toContain('透明材质: 48 面，忽略');
    const doc = document('ignored.json');
    expect(doc.settings.transparent).toBe('ignore');
    expect(doc.result.coverage.all.area).toBeCloseTo(6);
    expect(doc.result.coverage.all.coverage).toBe(1);
    expect(read('ignored.md')).toContain('| 透明材质 | 忽略 |');
    expect(read('ignored.md')).toContain('忽略：不遮挡视线，也不计入表面。');

    const inspected = await vcp('inspect', 'showcase.glb');
    expect(inspected.stdout).toContain(
      '注意: 48 个面用了透明、镂空或透射材质，面积 24.00：plan 和 evaluate 默认视为不透明，--transparent ignore 忽略它们。',
    );
  });

  it('let into cavities: the cameras are marked, and what they see there is told apart', async () => {
    const into = ['--preset', 'free', '--allow-cavities'];
    const { status, stdout } = await vcp('plan', 'room.obj', ...into, ...small);
    expect(status).toBe(0);
    expect(stdout).toContain('相机: 12');
    expect(stdout).toMatch(/覆盖率（空腔内）: \d+\.\d\d%/);
    const outside = await vcp('plan', 'room.obj', '--preset', 'free', ...small, '-o', 'out.json');
    expect(outside.stdout).not.toContain('空腔内）');
    expect(document('out.json').cameras.some((camera) => camera.in_cavity)).toBe(false);
    expect((await vcp('plan', 'room.obj', '--allow-cavities')).stderr).toContain('--preset free');
    const doc = document('room.vcp.json');
    expect(doc.settings.preset).toBe('free');
    expect(doc.result.aimed_at_surface?.cameras).toBeGreaterThan(0);
    expect(doc.cameras.some((camera) => camera.aimed_at_surface)).toBe(true);
    expect(doc.cameras.some((camera) => camera.in_cavity)).toBe(true);
    const { all, exterior } = doc.result.coverage;
    expect(doc.result.cavities.covered_area).toBeGreaterThan(0);
    expect(exterior.covered_area + doc.result.cavities.covered_area).toBeCloseTo(all.covered_area);
    const report = read('room.vcp.md');
    expect(report).toMatch(/\| 空腔内 \| \d/);
    expect(report).toContain('| 相机预设 | 自由 |');
    expect(report).toContain('| 空腔内 |');
    expect(report).toMatch(/\| 候选相机 \| \d+ 个环绕，\d+ 个对准表面/);
  });

  it('views made up to the number asked for are scored with the rest', async () => {
    const args = ['--candidates', '20', '--samples', '4000', '--check-samples', '8000', '-q'];
    await vcp('plan', 'sphere.glb', '--views', '30', '--exact', ...args, '-o', 'exact.json');
    const exact = document('exact.json');
    expect(exact.cameras).toHaveLength(20);
    expect(read('sphere.vcp.md')).toContain('候选相机只有 20 台，补不满 30 台');
    await vcp(
      'evaluate',
      'sphere.glb',
      '--cameras',
      'exact.json',
      '--no-compare',
      ...args,
      '-o',
      'again.json',
    );
    expect(document('again.json').result.coverage.all.covered_area).toBe(
      exact.result.coverage.all.covered_area,
    );
    // All twenty candidates are in the plan: nothing is left for want of views.
    expect(exact.result.missed.budget.area).toBe(0);
  });

  it('no camera can see anything: said in so many words', async () => {
    const { status, stdout } = await vcp('plan', 'sphere.glb', '--min-density', '1e9', ...small);
    expect(status).toBe(0);
    expect(stdout).toContain('相机: 0');
    expect(stdout).toContain('覆盖率（当前限制下可拍）: —');
    const report = read('sphere.vcp.md');
    expect(report).toContain('没有找到方案：当前限制下的相机拍不到任何表面');
    expect(report).not.toContain('和常见布局比');
    expect(report).not.toContain('NaN');
  });

  it('normals all pointing inward: the way out, and not that it is all inside', async () => {
    const hint = '法线整体朝内：--sides front 时外表面全都拍不到，加 --flip-normals 翻转。';
    const { status, stdout } = await vcp('plan', 'inward.obj', ...small);
    expect(status).toBe(0);
    expect(stdout).toContain('相机: 0');
    expect(stdout).toContain(`注意: ${hint}`);
    expect(stdout).not.toContain('封闭在内部');
    const report = read('inward.vcp.md');
    expect(report).toContain(`## 未覆盖\n\n${hint}\n`);
    expect(report).not.toContain('封闭在内部');
    const flipped = await vcp('plan', 'inward.obj', '--flip-normals', ...small);
    expect(flipped.stdout).toContain('覆盖率（外表面）: 100.00%');
  });

  it('given cameras the constraints would not allow are named', async () => {
    writeFileSync(
      join(folder, 'odd-cameras.json'),
      JSON.stringify([
        { position: [0, 0, 5], target: [0, 0, 0] },
        { position: [0, -5, 0], target: [0, 0, 0], up: [0, 0.5, 0] },
        { position: [0, 0, 0], target: [0, 0, 1] },
      ]),
    );
    const { status } = await vcp(
      'evaluate',
      'sphere.glb',
      '--cameras',
      'odd-cameras.json',
      '--preset',
      'turntable',
      ...small,
    );
    expect(status).toBe(0);
    const doc = document('sphere.vcp.json');
    expect(doc.result.given_outside_constraints).toEqual([2, 3]);
    // A number that is not one is written as null: none among the cameras.
    expect(JSON.stringify(doc.cameras)).not.toContain('null');
    const report = read('sphere.vcp.md');
    expect(report).toContain('第 2、3 台给定相机不符合当前的位置限制');
    expect(report).not.toContain('NaN');
  });
});

describe('inspect', () => {
  it('prints what the mesh is and what is wrong with it, and writes nothing', async () => {
    const { status, stdout } = await vcp('inspect', 'stl-inside.obj', '-q');
    expect(status).toBe(0);
    expect(stdout).toContain('格式: STL');
    expect(stdout).toContain('面数: 12');
    expect(stdout).toContain('水密: 是');
    expect(stdout).toContain('注意: 扩展名是 .obj');
    const flat = await vcp('inspect', 'flat.obj', '-q');
    expect(flat.status).toBe(0);
    expect(flat.stdout).toContain('退化面: 1');
  });
});

describe('in English', () => {
  const HAN = /[\u4e00-\u9fff]/;

  it('plans, reports and prints in it, and writes the same cameras', async () => {
    const args = ['plan', 'boxes.obj', '--views', '4', '--exact', ...small];
    const chinese = await vcp(...args, '-o', 'zh.json', '--report', 'zh.md');
    const english = await vcp(...args, '-o', 'en.json', '--report', 'en.md', '--lang', 'en');
    expect([chinese.status, english.status]).toEqual([0, 0]);
    expect(read('en.json')).toBe(read('zh.json'));
    expect(english.stdout).toContain('Coverage (exterior surface): ');
    expect(english.stderr).toContain('Sampling surface: ');
    expect(read('en.md')).toContain('## Coverage by number of cameras');
    for (const text of [english.stdout, english.stderr, read('en.md')])
      expect(text).not.toMatch(HAN);
    // The same report otherwise: as many lines, and the same numbers in its tables.
    const rows = (name: string) =>
      read(name)
        .split('\n')
        .filter((line) => /^\| [\d*]/.test(line));
    const numbers = (name: string) => rows(name).map((row) => row.match(/[\d.]+%?/g));
    expect(numbers('en.md')).toEqual(numbers('zh.md'));
    expect(read('en.md').split('\n').length).toBe(read('zh.md').split('\n').length);
  });

  it('inspects and evaluates in it', async () => {
    const inspected = await vcp('inspect', 'stl-inside.obj', '--lang=en');
    expect(inspected.stdout).toContain('Note: Named .obj but contains STL; read as STL.');
    expect(inspected.stdout).not.toMatch(HAN);
    const args = ['--cameras', 'en.json', '--report', 'scored.md', '-o', 'scored.json'];
    const scored = await vcp('evaluate', 'boxes.obj', ...args, '--lang', 'en', ...small);
    expect(scored.stdout).toContain('New plan of 2 cameras (exterior surface): ');
    expect(read('scored.md')).toContain('The 4 existing cameras cover ');
    expect(scored.stdout + read('scored.md')).not.toMatch(HAN);
  });

  it.each([
    [['plan'], 'vcp: missing model file'],
    [['plan', 'no.glb'], 'vcp: no.glb: file does not exist'],
    [['plan', 'empty.obj'], 'vcp: empty.obj: empty file'],
    [['plan', 'boxes.obj', '--views', 'x'], '--views x: must be a whole number between 1 and 1000'],
    [['plan', 'boxes.obj', '--fly'], 'vcp: unknown option --fly'],
    [['evaluate', 'boxes.obj'], 'vcp: evaluate needs --cameras FILE'],
  ])('says what is wrong with %j', async (args, message) => {
    const { status, stderr } = await vcp(...args, '--lang', 'en');
    expect(status).toBeGreaterThan(0);
    expect(stderr).toContain(message);
    expect(stderr).not.toMatch(HAN);
  });

  it('has the language from a file of options too, and no third one', async () => {
    writeFileSync(join(folder, 'english.json'), '{"lang": "en", "views": "x"}');
    const { stderr } = await vcp('plan', 'boxes.obj', '--config', 'english.json');
    expect(stderr).toContain('--views x: must be a whole number');
    const french = await vcp('inspect', 'boxes.obj', '--lang', 'fr');
    expect([french.status, french.stderr]).toEqual([
      2,
      'vcp: --lang fr: 应为 zh、en 之一\n用 node src/cli/main.ts --help 查看用法\n',
    ]);
  });
});

describe('the program itself', () => {
  const main = resolve(import.meta.dirname, '../../src/cli/main.ts');
  const speaking = (lang: string) => ({ ...process.env, LC_ALL: '', LC_MESSAGES: '', LANG: lang });

  it('speaks the language of the system', () => {
    const usage = (lang: string) =>
      spawnSync(process.execPath, [main, '-h'], { encoding: 'utf8', env: speaking(lang) }).stdout;
    expect(usage('en_US.UTF-8')).toContain('Usage: node src/cli/main.ts');
    expect(usage('fr_FR.UTF-8')).toContain('Usage: node src/cli/main.ts');
    expect(usage('zh_CN.UTF-8')).toContain('用法: node src/cli/main.ts');
  });

  it('prints its usage, and plans from a shell', () => {
    expect(
      execFileSync(process.execPath, [main, '--help'], {
        encoding: 'utf8',
        env: speaking('zh_CN'),
      }),
    ).toContain('用法: node src/cli/main.ts');
    const done = spawnSync(
      process.execPath,
      [
        main,
        'plan',
        'sphere.glb',
        '--views',
        '2',
        '-o',
        'shell.json',
        '--report',
        'shell.md',
        ...small,
      ],
      { cwd: folder, encoding: 'utf8', env: speaking('zh_CN.UTF-8') },
    );
    expect(done.status).toBe(0);
    expect(done.stdout).toContain('相机: 2');
    expect(document('shell.json').cameras).toHaveLength(2);
  });

  it('exits with 2 on a usage error and 1 on a file that cannot be read', () => {
    // In Chinese whatever the machine speaks, so that a runner set to English says the same.
    const env = speaking('zh_CN.UTF-8');
    const usage = spawnSync(process.execPath, [main, 'plan'], { encoding: 'utf8', env });
    expect(usage.status).toBe(2);
    expect(usage.stderr).toContain('vcp: 缺少模型文件');
    const file = spawnSync(process.execPath, [main, 'plan', 'nothing.stl'], {
      cwd: folder,
      encoding: 'utf8',
      env,
    });
    expect(file.status).toBe(1);
    expect(file.stderr.trim()).toBe('vcp: nothing.stl: 文件不存在');
  });
});
