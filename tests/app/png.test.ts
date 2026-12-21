/** Pictures written a few rows at a time are the pictures. */
import { expect, it } from 'vitest';
import { PngWriter } from '../../src/app/png.ts';
import { readPng } from '../helpers/png.ts';

const [width, height] = [37, 23];
const rgba = Uint8Array.from({ length: 4 * width * height }, (_, i) => (i * i * 31 + i) % 251);

it.each([true, false])('reads back as written; with alpha: %s', async (alpha) => {
  const png = new PngWriter(width, height, alpha);
  for (const [from, to] of [
    [0, 1],
    [1, 16],
    [16, height],
  ])
    await png.rows(rgba.subarray(4 * width * from, 4 * width * to));
  const picture = readPng(Buffer.concat(await png.end()));
  expect([picture.width, picture.height, picture.channels]).toEqual([width, height, alpha ? 4 : 3]);
  expect(picture.pixels).toEqual(alpha ? rgba : rgba.filter((_, i) => i % 4 !== 3));
});

it('can be given up', async () => {
  const png = new PngWriter(width, height, true);
  await png.rows(rgba.subarray(0, 4 * width));
  png.cancel();
  await expect(png.end()).rejects.toThrow();
});
