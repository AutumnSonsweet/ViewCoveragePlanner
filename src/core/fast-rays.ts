/**
 * The inner loops of the ray queries in WebAssembly (assembly/rays.ts), on a copy of the tree in
 * their own memory. They answer as the TypeScript in bvh.ts and visibility.ts does, bit for bit,
 * several times sooner.
 */
import { type Bvh, LEAF } from './bvh.ts';
import { RAYS_WASM } from './rays-wasm.ts';
import type { Samples } from './sampling.ts';
import type { View } from './visibility.ts';

export interface FastRays {
  /** As `occluder` in bvh.ts. */
  occluder(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    tmax: number,
    skip: number,
    first: number,
  ): number;
  /** As `visibleRow` in visibility.ts. */
  visibleRow(samples: Samples, view: View, out: Uint32Array, mask?: Uint32Array): void;
}

/** Not among the types of a library for Node and browsers alike. */
declare const WebAssembly: {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object) => { exports: object };
};

interface Exports {
  memory: { readonly buffer: ArrayBuffer; grow(pages: number): number };
  /** The first address not taken. */
  FREE: { readonly value: number };
  setTree(nodes: number, tri: number, triId: number, slack: number): void;
  setSamples(pos: number, nrm: number, tri: number, n: number): void;
  occluder: FastRays['occluder'];
  visibleRow(view: number, mask: number, out: number): void;
}

const PAGE = 65536;
/** Bytes of a node of the tree with four children to a node. */
const NODE = 128;
/** Coordinates outside this range come too near the ends of float32 for the box tests. */
const SIZES = [1e-9, 1e9];

/** A thread that has other work too keeps a second copy of the tree only up to this size. */
const MOST_TRIANGLES = 1_000_000;

/** Lets what is asked of this tree on the calling thread be answered the fast way. */
export function quicken(bvh: Bvh): void {
  if (bvh.triId.length <= MOST_TRIANGLES) bvh.fast ??= fastRays(bvh) ?? undefined;
}

/**
 * The fast queries for a tree, or `null` where there are none to be had: no WebAssembly with
 * SIMD, no memory for the copy, or a model too large or small in its units. The slow ones do then.
 */
export function fastRays(bvh: Bvh): FastRays | null {
  let largest = 0;
  for (const value of bvh.f32.subarray(0, 3)) largest = Math.max(largest, Math.abs(value));
  for (const value of bvh.f32.subarray(3, 6)) largest = Math.max(largest, Math.abs(value));
  if (!(largest > SIZES[0] && largest < SIZES[1]) || bvh.triId.length === 0) return null;
  try {
    const bytes = Uint8Array.from(atob(RAYS_WASM), (c) => c.charCodeAt(0));
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
    return rays(instance.exports as unknown as Exports, bvh, largest);
  } catch {
    return null;
  }
}

function rays(wasm: Exports, bvh: Bvh, largest: number): FastRays {
  const { memory } = wasm;
  // Everything lies one after the other from the first free address: the tree for good, then
  // a view, then the samples in use with room for a mask and a row of theirs.
  const align = (at: number) => Math.ceil(at / 16) * 16;
  const reserve = (bytes: number) => {
    const missing = bytes - memory.buffer.byteLength;
    if (missing > 0) memory.grow(Math.ceil(missing / PAGE));
  };
  const nodes = align(wasm.FREE.value);
  const tri = nodes + NODE * countWide(bvh);
  const triId = align(tri + bvh.tri.byteLength);
  const view = align(triId + bvh.triId.byteLength);
  const samplesAt = view + 8 * VIEW_FIELDS.length;
  reserve(samplesAt);
  widen(bvh, memory.buffer, nodes);
  new Float32Array(memory.buffer, tri, bvh.tri.length).set(bvh.tri);
  new Uint32Array(memory.buffer, triId, bvh.triId.length).set(bvh.triId);
  // Twice what rounding the start of a ray to float32 and taking it from a box can be off.
  wasm.setTree(nodes, tri, triId, largest * 2 ** -21);

  let current: Samples | null = null;
  let mask = 0;
  let row = 0;
  const use = (samples: Samples) => {
    if (samples === current) return;
    const { n } = samples;
    const nrm = samplesAt + 24 * n;
    const owner = nrm + 12 * n;
    const words = Math.ceil(n / 32);
    mask = owner + 4 * n;
    row = mask + 4 * words;
    reserve(row + 4 * words);
    new Float64Array(memory.buffer, samplesAt, 3 * n).set(samples.pos);
    new Float32Array(memory.buffer, nrm, 3 * n).set(samples.nrm);
    new Uint32Array(memory.buffer, owner, n).set(samples.tri);
    wasm.setSamples(samplesAt, nrm, owner, n);
    current = samples;
  };
  return {
    occluder: wasm.occluder,
    visibleRow(samples, camera, out, given) {
      use(samples);
      new Float64Array(memory.buffer, view, VIEW_FIELDS.length).set(
        VIEW_FIELDS.map((field) => Number(camera[field])),
      );
      if (given) new Uint32Array(memory.buffer, mask, given.length).set(given);
      wasm.visibleRow(view, given ? mask : 0, row);
      out.set(new Uint32Array(memory.buffer, row, out.length));
    },
  };
}

/** A view as `visibleRow` in assembly/rays.ts reads it. */
const VIEW_FIELDS = [
  ...(['px', 'py', 'pz', 'fx', 'fy', 'fz', 'rx', 'ry', 'rz', 'ux', 'uy', 'uz'] as const),
  ...(['halfX', 'halfY', 'near', 'far', 'pixels', 'cosMin', 'minDensity', 'offset'] as const),
  ...(['ortho', 'either'] as const),
];

const isLeaf = ({ u16 }: Bvh, n: number) => u16[2 * n + 15] === LEAF;

/** The up to four nodes of the tree that a node with room for four children holds. */
function childrenOf(bvh: Bvh, n: number): number[] {
  if (isLeaf(bvh, n)) return [n];
  const { f32, u32 } = bvh;
  const pair = (k: number) => [k + 8, k + u32[k + 6] * 8];
  const halfArea = (k: number) => {
    const [x, y, z] = [0, 1, 2].map((axis) => f32[k + 3 + axis] - f32[k + axis]);
    return x * y + y * z + z * x;
  };
  const children = pair(n);
  while (children.length < 4) {
    // The largest is the one most rays go into.
    let largest = -1;
    for (const child of children)
      if (!isLeaf(bvh, child) && (largest < 0 || halfArea(child) > halfArea(largest)))
        largest = child;
    if (largest < 0) break;
    children.splice(children.indexOf(largest), 1, ...pair(largest));
  }
  return children;
}

function countWide(bvh: Bvh): number {
  let count = 0;
  const open = [0];
  for (let n = open.pop(); n !== undefined; n = open.pop()) {
    count++;
    for (const child of childrenOf(bvh, n)) if (!isLeaf(bvh, child)) open.push(child);
  }
  return count;
}

/** Writes the tree with up to four children to a node, as assembly/rays.ts describes it. */
function widen(bvh: Bvh, memory: ArrayBuffer, at: number): void {
  const { f32, u32, u16 } = bvh;
  const boxes = new Float32Array(memory);
  const words = new Uint32Array(memory);
  let end = at;
  const write = (n: number): number => {
    const node = end;
    end += NODE;
    const children = childrenOf(bvh, n);
    for (let c = 0; c < 4; c++) {
      const child = children[c];
      const base = node / 4 + c;
      for (let k = 0; k < 6; k++)
        boxes[base + 4 * k] = child === undefined ? (k < 3 ? Infinity : -Infinity) : f32[child + k];
      const leaf = child !== undefined && isLeaf(bvh, child);
      words[base + 28] = leaf ? u16[2 * child + 14] : 0;
      words[base + 24] = child === undefined ? 0 : leaf ? u32[child + 6] : write(child);
    }
    return node;
  };
  write(0);
}
