/** Shapes whose coverage has a closed form, and ways to damage a mesh. Normals point outwards. */
import { type Mesh, makeMesh, mergeMeshes } from '../../src/core/mesh.ts';
import type { Rng } from '../../src/core/rng.ts';

type V3 = [number, number, number];

/** A sphere of 20 * 4^subdivisions triangles, its vertices exactly on the radius. */
export function icosphere(subdivisions = 5, radius = 1): Mesh {
  const t = (1 + Math.sqrt(5)) / 2;
  const unit = (v: V3): V3 => {
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const verts: V3[] = (
    [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ] as V3[]
  ).map(unit);
  let faces: V3[] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  for (let s = 0; s < subdivisions; s++) {
    const midpoints = new Map<number, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? a * 1e7 + b : b * 1e7 + a;
      let m = midpoints.get(key);
      if (m === undefined) {
        m = verts.length;
        verts.push(
          unit([verts[a][0] + verts[b][0], verts[a][1] + verts[b][1], verts[a][2] + verts[b][2]]),
        );
        midpoints.set(key, m);
      }
      return m;
    };
    faces = faces.flatMap(([a, b, c]): V3[] => {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      return [
        [a, ab, ca],
        [b, bc, ab],
        [c, ca, bc],
        [ab, bc, ca],
      ];
    });
  }
  return makeMesh(
    verts.flatMap((v) => v.map((x) => x * radius)),
    faces.flat(),
    'sphere',
  );
}

/** An axis-aligned box of `seg` squares along each edge. */
export function box(size: number | V3 = 1, center: V3 = [0, 0, 0], seg = 1, name = 'box'): Mesh {
  const half = (typeof size === 'number' ? [size, size, size] : size).map((s) => s / 2);
  const P: number[] = [];
  const I: number[] = [];
  for (const axis of [0, 1, 2]) {
    for (const sign of [1, -1]) {
      // (u, v, axis) is a right-handed triple, so a, b, d runs anticlockwise seen from +axis.
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      const base = P.length / 3;
      for (let j = 0; j <= seg; j++) {
        for (let i = 0; i <= seg; i++) {
          const p = [0, 0, 0];
          p[axis] = sign * half[axis];
          p[u] = ((i / seg) * 2 - 1) * half[u];
          p[v] = ((j / seg) * 2 - 1) * half[v];
          P.push(p[0] + center[0], p[1] + center[1], p[2] + center[2]);
        }
      }
      for (let j = 0; j < seg; j++) {
        for (let i = 0; i < seg; i++) {
          const a = base + j * (seg + 1) + i;
          const b = a + 1;
          const c = a + seg + 1;
          const d = c + 1;
          if (sign > 0) I.push(a, b, d, a, d, c);
          else I.push(a, d, b, a, c, d);
        }
      }
    }
  }
  return makeMesh(P, I, name);
}

/** A closed box of edge 2 with a closed box of edge 1 inside: area 24 + 6. */
export function nestedBoxes(seg = 4): Mesh {
  return mergeMeshes([box(2, [0, 0, 0], seg, 'outer'), box(1, [0, 0, 0], seg, 'inner')]);
}

/** The inside of a closed box of edge 2, facing in, with a door of side 1 in the +x wall. */
export function room(offset = 0): Mesh {
  const shell = box(2, [offset, offset, offset], 8);
  const I = shell.indices.slice();
  for (let t = 0; t < I.length; t += 3) [I[t + 1], I[t + 2]] = [I[t + 2], I[t + 1]];
  return withoutTriangles(
    makeMesh(shell.positions, I),
    (x, y, z) => x - offset > 0.99 && Math.abs(y - offset) < 0.5 && Math.abs(z - offset) < 0.5,
  );
}

/** A rectangle in the plane z = z0, facing +z. */
export function plate(lx = 1, ly = 1, z0 = 0, seg = 1, name = 'plate'): Mesh {
  const P: number[] = [];
  const I: number[] = [];
  for (let j = 0; j <= seg; j++)
    for (let i = 0; i <= seg; i++) P.push((i / seg - 0.5) * lx, (j / seg - 0.5) * ly, z0);
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i;
      const b = a + 1;
      const c = a + seg + 1;
      const d = c + 1;
      I.push(a, b, d, a, d, c);
    }
  }
  return makeMesh(P, I, name);
}

export interface Hole {
  /** Radius and height of the cylinder, its axis along z from 0 to H. */
  R: number;
  H: number;
  /** Radius and depth of the hole drilled down the axis from the top. */
  r: number;
  h: number;
}

/**
 * A cylinder with a blind hole; with a wide deep hole it is a cup. Parts: side, bottom, topRing,
 * holeWall, holeFloor. Areas: 2 pi R H, pi R^2, pi (R^2 - r^2), 2 pi r h, pi r^2.
 */
export function holeCylinder({ R, H, r, h }: Hole, seg = 256, rings = 24): Mesh {
  const ring =
    (radius: number, z: number) =>
    (k: number): V3 => [
      radius * Math.cos((2 * Math.PI * k) / seg),
      radius * Math.sin((2 * Math.PI * k) / seg),
      z,
    ];
  // A strip lofted between two rings; `outward`: normal = direction round the ring x direction of the loft.
  const strip = (
    name: string,
    from: (k: number) => V3,
    to: (k: number) => V3,
    outward: boolean,
  ) => {
    const P: number[] = [];
    const I: number[] = [];
    for (let j = 0; j <= rings; j++) {
      for (let k = 0; k <= seg; k++) {
        const a = from(k);
        const b = to(k);
        P.push(...a.map((v, axis) => v + ((b[axis] - v) * j) / rings));
      }
    }
    for (let j = 0; j < rings; j++) {
      for (let k = 0; k < seg; k++) {
        const a = j * (seg + 1) + k;
        const b = a + 1;
        const c = a + seg + 1;
        const d = c + 1;
        if (outward) I.push(a, b, d, a, d, c);
        else I.push(a, d, b, a, c, d);
      }
    }
    return makeMesh(P, I, name);
  };
  return mergeMeshes([
    strip('side', ring(R, 0), ring(R, H), true),
    strip('bottom', ring(0, 0), ring(R, 0), true),
    strip('topRing', ring(r, H), ring(R, H), false),
    strip('holeWall', ring(r, H - h), ring(r, H), false),
    strip('holeFloor', ring(0, H - h), ring(r, H - h), false),
  ]);
}

export function holeAreas({ R, H, r, h }: Hole) {
  return {
    side: 2 * Math.PI * R * H,
    bottom: Math.PI * R * R,
    topRing: Math.PI * (R * R - r * r),
    holeWall: 2 * Math.PI * r * h,
    holeFloor: Math.PI * r * r,
  };
}

/** The mesh without the triangles whose centroid `drop` accepts. */
export function withoutTriangles(
  mesh: Mesh,
  drop: (x: number, y: number, z: number) => boolean,
): Mesh {
  const { positions: P, indices: I } = mesh;
  const keep: number[] = [];
  for (let t = 0; t < I.length / 3; t++) {
    const c = [0, 1, 2].map(
      (axis) =>
        (P[I[3 * t] * 3 + axis] + P[I[3 * t + 1] * 3 + axis] + P[I[3 * t + 2] * 3 + axis]) / 3,
    );
    if (!drop(c[0], c[1], c[2])) keep.push(I[3 * t], I[3 * t + 1], I[3 * t + 2]);
  }
  return makeMesh(P, keep);
}

/** The mesh with a share of its triangles wound the other way. */
export function withFlippedTriangles(mesh: Mesh, share: number, rng: Rng): Mesh {
  const I = mesh.indices.slice();
  for (let t = 0; t < I.length / 3; t++)
    if (rng() < share) [I[3 * t + 1], I[3 * t + 2]] = [I[3 * t + 2], I[3 * t + 1]];
  return makeMesh(mesh.positions, I);
}

/** The mesh with more vertices and more triangles; the new indices count from the first vertex of all. */
export function withTriangles(mesh: Mesh, extraPositions: number[], extraIndices: number[]): Mesh {
  return makeMesh([...mesh.positions, ...extraPositions], [...mesh.indices, ...extraIndices]);
}
