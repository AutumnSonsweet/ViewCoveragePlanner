/**
 * What is wrong with a mesh, counted at import. Nothing here stops the planner: the report says
 * which of its numbers a defect touches.
 *
 * Vertices at exactly the same position count as one, so that formats which repeat them (STL,
 * glTF with split normals) are judged by their geometry.
 */
import { type Mesh, triangleGeometry } from './mesh.ts';

export interface MeshReport {
  triangles: number;
  vertices: number;
  /** Vertices left after those at the same position are counted once. */
  weldedVertices: number;
  /** Pieces not joined to each other by any shared vertex. */
  components: number;
  totalArea: number;
  /** Triangles of no area: a repeated vertex, or three in a line. */
  degenerateFaces: number;
  /** Triangles with a vertex that is not a finite number or that names no vertex. */
  invalidFaces: number;
  /** Triangles on the same three vertices as an earlier one. */
  duplicateFaces: number;
  /** Edges with one triangle: the rim of a hole or of an open sheet. */
  boundaryEdges: number;
  /** Edges with more than two triangles. */
  nonManifoldEdges: number;
  /** Edges whose two triangles wind in opposite senses, so their normals disagree. */
  inconsistentEdges: number;
  /** No boundary and no non-manifold edge. */
  watertight: boolean;
  /** No edge whose two triangles disagree. */
  consistentNormals: boolean;
  /** A closed, consistently wound mesh whose normals point inwards; `null` when it cannot be told. */
  inwardNormals: boolean | null;
  /** Triangles of materials that can be seen through, and their area. */
  transparentFaces: number;
  transparentArea: number;
}

export function inspectMesh(mesh: Mesh, geometry = triangleGeometry(mesh)): MeshReport {
  const { indices: I } = mesh;
  const nt = I.length / 3;
  const { weld, count: nw } = weldVertices(mesh.positions);

  // The triangles topology is counted on: an area, and three different welded vertices.
  const faces: number[] = [];
  for (let t = 0; t < nt; t++) if (geometry.areas[t] > 0) faces.push(t);
  const corner = (t: number, k: number) => weld[I[3 * t + k]];

  let transparentFaces = 0;
  let transparentArea = 0;
  if (mesh.transparent) {
    for (let t = 0; t < nt; t++) {
      if (!mesh.transparent[t]) continue;
      transparentFaces++;
      transparentArea += geometry.areas[t];
    }
  }

  const edges = countEdges(faces, corner, nw);
  const watertight = faces.length > 0 && edges.boundary === 0 && edges.nonManifold === 0;
  const consistentNormals = edges.inconsistent === 0;
  return {
    triangles: nt,
    vertices: mesh.positions.length / 3,
    weldedVertices: nw,
    components: countComponents(faces, corner, nw),
    totalArea: geometry.totalArea,
    degenerateFaces: geometry.degenerate,
    invalidFaces: geometry.invalid,
    duplicateFaces: countDuplicateFaces(faces, corner),
    boundaryEdges: edges.boundary,
    nonManifoldEdges: edges.nonManifold,
    inconsistentEdges: edges.inconsistent,
    watertight,
    consistentNormals,
    inwardNormals: watertight && consistentNormals ? signedVolume(mesh, faces) < 0 : null,
    transparentFaces,
    transparentArea,
  };
}

/**
 * Maps each vertex to the first vertex at the same position; `count` is how many are distinct.
 * @param marks a word to each vertex that must be the same as well
 */
export function weldVertices(
  positions: Float32Array,
  marks?: Uint32Array,
): { weld: Uint32Array; count: number } {
  const nv = positions.length / 3;
  // +0 so that -0 and 0, equal as positions, have the same bits.
  const P = positions.map((v) => v + 0);
  const B = new Uint32Array(P.buffer);
  const size = 2 ** Math.ceil(Math.log2(Math.max(2 * nv, 16)));
  const table = new Int32Array(size).fill(-1);
  const weld = new Uint32Array(nv);
  const first = new Uint32Array(nv);
  let count = 0;
  for (let v = 0; v < nv; v++) {
    const x = B[3 * v];
    const y = B[3 * v + 1];
    const z = B[3 * v + 2];
    const mark = marks ? marks[v] : 0;
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = (h ^ Math.imul(mark, 49979687)) >>> 0;
    h = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const id = table[h];
      if (id < 0) {
        table[h] = count;
        first[count] = v;
        weld[v] = count++;
        break;
      }
      const u = first[id];
      const same = B[3 * u] === x && B[3 * u + 1] === y && B[3 * u + 2] === z;
      if (same && (!marks || marks[u] === mark)) {
        weld[v] = id;
        break;
      }
      h = (h + 1) & (size - 1);
    }
  }
  return { weld, count };
}

type Corner = (t: number, k: number) => number;

function countEdges(faces: number[], corner: Corner, nw: number) {
  // Each triangle side is filed under the lower of its two vertices, as the higher one and
  // which way the triangle runs along it. With each vertex's sides sorted, the sides of one
  // edge are next to each other. (One number for both vertices would not stay exact for the
  // largest meshes.)
  const sides = faces.length * 3;
  const start = new Uint32Array(nw + 1);
  const eachSide = (visit: (low: number, key: number) => void) => {
    for (const t of faces) {
      for (let k = 0; k < 3; k++) {
        const u = corner(t, k);
        const w = corner(t, (k + 1) % 3);
        if (u < w) visit(u, 2 * w);
        else visit(w, 2 * u + 1);
      }
    }
  };
  eachSide((low) => start[low + 1]++);
  for (let v = 0; v < nw; v++) start[v + 1] += start[v];
  const keys = new Uint32Array(sides);
  const next = start.slice(0, nw);
  eachSide((low, key) => {
    keys[next[low]++] = key;
  });
  let boundary = 0;
  let nonManifold = 0;
  let inconsistent = 0;
  for (let v = 0; v < nw; v++) {
    const end = start[v + 1];
    // A vertex has a handful of sides as a rule, sorted in place; a hub of thousands is rare.
    if (end - start[v] > 32) keys.subarray(start[v], end).sort();
    else {
      for (let i = start[v] + 1; i < end; i++) {
        const key = keys[i];
        let j = i;
        for (; j > start[v] && keys[j - 1] > key; j--) keys[j] = keys[j - 1];
        keys[j] = key;
      }
    }
    for (let i = start[v]; i < end; ) {
      const other = keys[i] >>> 1;
      let forward = 0;
      let j = i;
      for (; j < end && keys[j] >>> 1 === other; j++) if (keys[j] % 2 === 0) forward++;
      if (j - i === 1) boundary++;
      else if (j - i > 2) nonManifold++;
      else if (forward !== 1) inconsistent++;
      i = j;
    }
  }
  return { boundary, nonManifold, inconsistent };
}

function countDuplicateFaces(faces: number[], corner: Corner): number {
  const sorted = new Uint32Array(faces.length * 3);
  faces.forEach((t, i) => {
    sorted.set(
      [corner(t, 0), corner(t, 1), corner(t, 2)].sort((a, b) => a - b),
      3 * i,
    );
  });
  const compare = (a: number, b: number) =>
    sorted[3 * a] - sorted[3 * b] ||
    sorted[3 * a + 1] - sorted[3 * b + 1] ||
    sorted[3 * a + 2] - sorted[3 * b + 2];
  const order = Uint32Array.from(faces, (_, i) => i).sort(compare);
  let duplicates = 0;
  for (let i = 1; i < order.length; i++) if (compare(order[i - 1], order[i]) === 0) duplicates++;
  return duplicates;
}

function countComponents(faces: number[], corner: Corner, nw: number): number {
  const parent = Int32Array.from({ length: nw }, (_, i) => i);
  const find = (v: number) => {
    while (parent[v] !== v) {
      parent[v] = parent[parent[v]];
      v = parent[v];
    }
    return v;
  };
  const used = new Uint8Array(nw);
  for (const t of faces) {
    const a = find(corner(t, 0));
    for (let k = 0; k < 3; k++) used[corner(t, k)] = 1;
    for (let k = 1; k < 3; k++) parent[find(corner(t, k))] = a;
  }
  let components = 0;
  for (let v = 0; v < nw; v++) if (used[v] && find(v) === v) components++;
  return components;
}

/** Six times the enclosed volume, positive when the normals point outwards. */
function signedVolume(mesh: Mesh, faces: number[]): number {
  const { positions: P, indices: I } = mesh;
  // Measured from one of the vertices, to keep the terms small for a mesh far from the origin.
  const o = I[3 * faces[0]] * 3;
  let volume = 0;
  for (const t of faces) {
    const a = I[3 * t] * 3;
    const b = I[3 * t + 1] * 3;
    const c = I[3 * t + 2] * 3;
    const ax = P[a] - P[o];
    const ay = P[a + 1] - P[o + 1];
    const az = P[a + 2] - P[o + 2];
    const bx = P[b] - P[o];
    const by = P[b + 1] - P[o + 1];
    const bz = P[b + 2] - P[o + 2];
    const cx = P[c] - P[o];
    const cy = P[c + 1] - P[o + 1];
    const cz = P[c + 2] - P[o + 2];
    volume += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return volume;
}
