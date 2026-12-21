/** Files dropped on the page: which is the model, and which it refers to. */
import { describe, expect, it } from 'vitest';
import { findFile, pickModel } from '../../src/app/files.ts';

const files = (...paths: string[]) => paths.map((path) => ({ path, size: 1 }));

describe('the model among the files', () => {
  it('is the one of a format read, with whatever comes along', () => {
    const given = files('scene/a.png', 'scene/a.bin', 'scene/a.gltf');
    expect(pickModel(given)).toEqual({ model: given[2] });
  });
  it('is the only file, whatever it is called', () => {
    const given = files('scan.dat');
    expect(pickModel(given)).toEqual({ model: given[0] });
  });
  it('is not guessed at', () => {
    const wrong = (...paths: string[]) => {
      const picked = pickModel(files(...paths));
      return 'error' in picked ? picked.error() : null;
    };
    expect(wrong('a.glb', 'b.obj')).toBe('包含 2 个模型文件（a.glb、b.obj），一次只能导入一个');
    expect(wrong('a.png', 'b.bin')).toBe('没有模型文件（支持 .glb .gltf .obj .ply .stl）');
  });
});

describe('a file the model names', () => {
  const given = files('scene/a.gltf', 'scene/data/a.bin', 'other/a.bin', 'B.BIN');
  it.each([
    ['data/a.bin', 'scene/data/a.bin'],
    ['./data/../data/a.bin', 'scene/data/a.bin'],
    ['../other/a.bin', 'other/a.bin'],
    // Chosen in a dialog, files come without their folders.
    ['textures/b.bin', 'B.BIN'],
  ])('%s', (uri, path) => {
    expect(findFile(given, given[0], uri)?.path).toBe(path);
  });
  it('that was not given', () => {
    expect(findFile(given, given[0], 'c.bin')).toBeNull();
  });
});
