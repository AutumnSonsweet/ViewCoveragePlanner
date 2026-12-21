/**
 * Writes the model that comes with the page and its plan, as public/sample/:
 *   node scripts/sample.ts [folder with marble_bust_01_1k.gltf and marble_bust_01.bin]
 * from https://polyhaven.com/a/marble_bust_01 (glTF, 1k). Only the positions and triangles are
 * kept. Without a folder the model there is left as it is and planned for again.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INITIAL, toRequest } from '../src/app/params.ts';
import { Session } from '../src/app/session.ts';
import { rayPool } from '../src/node/ray-pool.ts';

const OUT = new URL('../public/sample/', import.meta.url);
const MODEL = new URL('marble_bust.glb', OUT);

mkdirSync(OUT, { recursive: true });
const folder = process.argv[2];
if (folder) {
  const gltf = JSON.parse(readFileSync(resolve(folder, 'marble_bust_01_1k.gltf'), 'utf8'));
  writeFileSync(MODEL, strip(gltf, readFileSync(resolve(folder, gltf.buffers[0].uri))));
}

const session = new Session(readFileSync(MODEL), 'marble_bust.glb', () => null, rayPool, true);
const request = toRequest(INITIAL, session.info.radius);
const { signal } = new AbortController();
const outcome = await session.plan({ request, drawn: 'opaque' }, signal);
const open = await session.openness('opaque', signal);
session.close();

// The numbers as JSON; the arrays one after the other in a file of their own.
const { counted, causes, cover: _, display: __, ...rest } = outcome;
const { seen, tone } = counted;
const arrays: Uint8Array[] = [];
const stored = Object.fromEntries(
  Object.entries(causes).map(([cause, { positions, ...places }]) => {
    arrays.push(new Uint8Array(positions.buffer));
    return [cause, places];
  }),
);
writeFileSync(new URL('plan.bin', OUT), Buffer.concat([...arrays, seen, tone, open]));
writeFileSync(
  new URL('plan.json', OUT),
  `${JSON.stringify({ ...rest, causes: stored, triangles: seen.length })}\n`,
);
const { views, coverage } = rest.document.result;
console.log(`${views} cameras, ${(100 * coverage.exterior.coverage).toFixed(2)} %`);

interface Gltf {
  nodes: { name: string; translation?: number[] }[];
  meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
  accessors: { bufferView: number }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
}

/** A .glb with nothing but the surface of the one mesh. */
function strip(gltf: Gltf, bin: Buffer): Buffer {
  const [{ attributes, indices }] = gltf.meshes[0].primitives;
  const kept = [attributes.POSITION, indices].map((index) => {
    const accessor = gltf.accessors[index];
    const { byteOffset = 0, byteLength } = gltf.bufferViews[accessor.bufferView];
    return { accessor, bytes: padded(bin.subarray(byteOffset, byteOffset + byteLength), 0) };
  });
  const body = Buffer.concat(kept.map(({ bytes }) => bytes));
  const { name, translation } = gltf.nodes[0];
  const json = {
    asset: {
      version: '2.0',
      copyright: 'CC0, Marble Bust 01 by Rico Cilliers, https://polyhaven.com/a/marble_bust_01',
    },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0, translation }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: kept.map(({ accessor }, i) => ({ ...accessor, bufferView: i })),
    bufferViews: kept.map(({ bytes }, i) => ({
      buffer: 0,
      byteOffset: i === 0 ? 0 : kept[0].bytes.length,
      byteLength: bytes.length,
    })),
    buffers: [{ byteLength: body.length }],
  };
  const text = padded(Buffer.from(JSON.stringify(json)), 32);
  const words = (...values: number[]) => Buffer.from(Uint32Array.from(values).buffer);
  return Buffer.concat([
    words(0x46546c67, 2, 28 + text.length + body.length),
    words(text.length, 0x4e4f534a),
    text,
    words(body.length, 0x004e4942),
    body,
  ]);
}

/** Filled up to a multiple of four bytes. */
function padded(bytes: Buffer, fill: number): Buffer {
  return Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, fill)]);
}
