/**
 * Coverage against closed forms. Every estimate must lie within three standard errors of the
 * exact share (see `tolerance`).
 */
import { describe, expect, it } from 'vitest';
import { baselines } from '../../src/core/baselines.ts';
import { fullBits, makeBits, popcount } from '../../src/core/bits.ts';
import { cross, DEG, normalize } from '../../src/core/camera.ts';
import { mergeMeshes, triangleGeometry } from '../../src/core/mesh.ts';
import { probeSamples, type Sought } from '../../src/core/probe.ts';
import { cameraSpace, FULL_AZIMUTH, FULL_ELEVATION } from '../../src/core/space.ts';
import {
  camera,
  capUnion,
  expectShare,
  partShare,
  type Setup,
  seen,
  setup,
  share,
} from '../helpers/measure.ts';
import { constraints } from '../helpers/plan.ts';
import {
  box,
  type Hole,
  holeAreas,
  holeCylinder,
  icosphere,
  nestedBoxes,
  plate,
  withTriangles,
} from '../helpers/shapes.ts';

/** A field of view that holds a unit sphere seen from distance `d`, with two degrees to spare. */
const fovFor = (d: number) => (2 * Math.asin(1 / d)) / DEG + 2;

describe('sphere', () => {
  const s = setup(icosphere(6));
  const n = s.samples.n;
  const tilted = camera([1.5, 2.5, 4], [0, 0, 0], 40, { orthoHalfHeight: 1.1 });

  it.each([1.2, 1.5, 2, 3, 5, 10])('perspective camera at %s radii sees (1 - r/d) / 2', (d) => {
    expectShare(share(s, [camera([0, 0, d], [0, 0, 0], fovFor(d))]), (1 - 1 / d) / 2, n);
  });

  it('orthographic camera sees half', () => {
    // Off the symmetry planes of the mesh: along one, a ring of facets is exactly edge-on.
    expectShare(share(s, [tilted]), 0.5, n);
  });

  it.each([
    [3, 60],
    [3, 75],
    [2, 45],
  ])('at %s radii with incidence <= %s degrees', (d, a) => {
    const cap = a * DEG - Math.asin(Math.sin(a * DEG) / d);
    const got = share(s, [camera([0, 0, d], [0, 0, 0], fovFor(d))], { maxIncidence: a });
    expectShare(got, (1 - Math.cos(cap)) / 2, n);
  });

  it('orthographic camera with incidence <= 60 degrees sees a quarter', () => {
    expectShare(share(s, [tilted], { maxIncidence: 60 }), 0.25, n);
  });

  it.each([
    [2, 30, 1],
    [1.5, 50, 1.5],
  ])(
    'off-centre camera near %s radii, the frame of %s degrees cutting the cap',
    (d, fov, aspect) => {
      const at = [0.3, 0.2, d];
      const f = normalize([-at[0], -at[1], -at[2]]);
      const r = normalize(cross(f, [0, 1, 0]));
      const u = cross(r, f);
      const tanY = Math.tan((fov * DEG) / 2);
      const M = 4_000_000;
      let inside = 0;
      for (let i = 0; i < M; i++) {
        const z = 1 - (2 * (i + 0.5)) / M;
        const rr = Math.sqrt(1 - z * z);
        const phi = i * 2.399963229728653;
        const p = [rr * Math.cos(phi), rr * Math.sin(phi), z];
        const v = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
        if (p[0] * v[0] + p[1] * v[1] + p[2] * v[2] >= 0) continue;
        const depth = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
        const x = v[0] * r[0] + v[1] * r[1] + v[2] * r[2];
        const y = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
        if (Math.abs(x) <= depth * tanY * aspect && Math.abs(y) <= depth * tanY) inside++;
      }
      expectShare(share(s, [camera(at, [0, 0, 0], fov, { aspect })]), inside / M, n);
    },
  );

  it.each([
    [4, 60],
    [6, 60],
    [8, 60],
    [12, 45],
  ])('the fixed layout of %s cameras at 3 radii with incidence <= %s degrees', (count, a) => {
    const space = cameraSpace(s.scene.bounds, {
      upAxis: 'y',
      lens: { fovY: 45, aspect: 1, ortho: false },
      azimuth: FULL_AZIMUTH,
      elevation: FULL_ELEVATION,
      distance: [3, 3],
      frameAll: false,
      free: false,
    });
    const layout = baselines(space, count).at(-1);
    expect(layout?.cameras).toHaveLength(count);
    const cameras = layout?.cameras ?? [];
    const cap = a * DEG - Math.asin(Math.sin(a * DEG) / 3);
    const exact = capUnion(
      cameras.map((c) => normalize(c.position)),
      cap,
    );
    expectShare(share(s, cameras, { maxIncidence: a }), exact, n);
  });
});

describe.each([1, 8])('cube of %s squares to an edge', (seg) => {
  const s = setup(box(1, [0, 0, 0], seg));
  const n = s.samples.n;
  const far = camera([300, 300, 300], [0, 0, 0], 1);

  it('along a face normal: one face', () =>
    expectShare(share(s, [camera([0, 0, 4], [0, 0, 0])]), 1 / 6, n));
  it('along an edge diagonal: two faces', () =>
    expectShare(share(s, [camera([3, 0, 3], [0, 0, 0])]), 2 / 6, n));
  it('along the space diagonal: three faces', () =>
    expectShare(share(s, [camera([3, 3, 3], [0, 0, 0])]), 3 / 6, n));
  it('two opposite space diagonals: all six', () => {
    expectShare(share(s, [camera([3, 3, 3], [0, 0, 0]), camera([-3, -3, -3], [0, 0, 0])]), 1, n);
  });
  it('close up, only the middle of a face is in the frame', () => {
    const side = 2 * 0.5 * Math.tan((40 * DEG) / 2);
    expectShare(share(s, [camera([0, 0, 1], [0, 0, 0], 40)]), (side * side) / 6, n);
  });
  // From the space diagonal every face is seen at 54.74 degrees.
  it('incidence <= 54 degrees from the space diagonal: nothing', () =>
    expectShare(share(s, [far], { maxIncidence: 54 }), 0, n));
  it('incidence <= 56 degrees from the space diagonal: three faces', () =>
    expectShare(share(s, [far], { maxIncidence: 56 }), 0.5, n));
});

describe('closed box inside a closed box', () => {
  const mesh = nestedBoxes();
  const s = setup(mesh);
  const outside = [
    [3, 3, 3],
    [-3, 3, 3],
    [3, -3, 3],
    [3, 3, -3],
    [-3, -3, 3],
    [-3, 3, -3],
    [3, -3, -3],
    [-3, -3, -3],
  ].map((p) => camera(p, [0, 0, 0], 60));

  it('cameras outside see 24 of the 30', () =>
    expectShare(share(s, outside), 24 / 30, s.samples.n));

  it('lines of sight out of the model find the same 24', () => {
    const all = fullBits(s.samples.n);
    const target = {
      center: s.scene.bounds.center,
      radius: s.scene.bounds.radius * 1.001,
      space: cameraSpace(s.scene.bounds, constraints()),
    };
    const probe = (sought: Sought) => {
      const bits = makeBits(s.samples.n);
      probeSamples(s.scene.bvh, s.samples, target, s.rule, 64, all, sought, 0, all.length, bits);
      return bits;
    };
    const found = probe('outside');
    // With no limits on the cameras, whatever is seen from outside is within reach.
    expect(probe('reachable')).toEqual(found);
    expectShare(popcount(found) / s.samples.n, 24 / 30, s.samples.n);
    // And they are the samples the cameras see.
    const cameras = seen(s, outside);
    expect(found.every((word, w) => (word & ~cameras[w]) === 0)).toBe(true);
    expectShare(popcount(cameras) / popcount(found), 1, popcount(found));
  });

  it('counting both sides of every face: 24 of the 60', () => {
    const both = setup(mesh, 200_000, true);
    expectShare(share(both, outside), 24 / 60, both.samples.n);
  });
});

/** The exact conditions for each part of the cylinder with a hole, summed over a fine grid. */
function holeReference({ R, H, r, h }: Hole, c: number[]) {
  const Q = 1500;
  let side = 0;
  for (let i = 0; i < Q; i++) {
    const phi = ((i + 0.5) / Q) * 2 * Math.PI;
    if (Math.cos(phi) * (c[0] - R * Math.cos(phi)) + Math.sin(phi) * (c[1] - R * Math.sin(phi)) > 0)
      side++;
  }
  // The floor: the line of sight must leave through the mouth, the disc of radius r at z = H.
  const zf = H - h;
  let floor = 0;
  let floorAll = 0;
  let wall = 0;
  for (let i = 0; i < Q; i++) {
    for (let j = 0; j < Q; j++) {
      const x = (((i + 0.5) / Q) * 2 - 1) * r;
      const y = (((j + 0.5) / Q) * 2 - 1) * r;
      if (x * x + y * y <= r * r) {
        floorAll++;
        const k = h / (c[2] - zf);
        if (c[2] > H && (x + (c[0] - x) * k) ** 2 + (y + (c[1] - y) * k) ** 2 < r * r) floor++;
      }
      // The wall: it must face the camera, and the line must leave through the mouth.
      const phi = ((i + 0.5) / Q) * 2 * Math.PI;
      const z = zf + ((j + 0.5) / Q) * h;
      const wx = r * Math.cos(phi);
      const wy = r * Math.sin(phi);
      if (-Math.cos(phi) * (c[0] - wx) - Math.sin(phi) * (c[1] - wy) <= 0) continue;
      const k = (H - z) / (c[2] - z);
      if (c[2] > H && (wx + (c[0] - wx) * k) ** 2 + (wy + (c[1] - wy) * k) ** 2 < r * r) wall++;
    }
  }
  return {
    side: side / Q,
    topRing: c[2] > H ? 1 : 0,
    holeFloor: floor / floorAll,
    holeWall: wall / (Q * Q),
  };
}

describe('cylinder with a blind hole', () => {
  const hole: Hole = { R: 1, H: 2, r: 0.4, h: 1.2 };
  const s = setup(holeCylinder(hole), 400_000);
  const areas = holeAreas(hole);
  const total = Object.values(areas).reduce((a, b) => a + b, 0);

  it('has the area of the true shape', () => {
    expect(Math.abs(triangleGeometry(s.scene.mesh).totalArea - total)).toBeLessThan(total * 2e-4);
  });

  describe.each([
    [0, 4],
    [10, 4],
    [20, 4],
    [35, 4],
    [60, 4],
    [10, 1.5],
  ])('camera %s degrees off the axis, %s from the mouth', (beta, L) => {
    const at = [L * Math.sin(beta * DEG), 0, hole.H + L * Math.cos(beta * DEG)];
    const bits = seen(s, [camera(at, [0, 0, hole.H / 2], 80)]);
    const exact = holeReference(hole, at);

    it('whole', () => {
      const sum =
        exact.side * areas.side +
        exact.topRing * areas.topRing +
        exact.holeWall * areas.holeWall +
        exact.holeFloor * areas.holeFloor;
      expectShare(popcount(bits) / s.samples.n, sum / total, s.samples.n);
    });
    it('wall of the hole', () => {
      const wall = partShare(s, bits, 'holeWall');
      expectShare(wall.share, exact.holeWall, wall.n);
    });
    it('floor of the hole', () => {
      const floor = partShare(s, bits, 'holeFloor');
      expectShare(floor.share, exact.holeFloor, floor.n);
    });
  });
});

describe('two parallel plates', () => {
  const pair = (gap: number): Setup => setup(mergeMeshes([plate(1, 1, 0), plate(1, 1, gap)]));

  it.each([
    [0.1, 0, 3],
    [0.1, 2, 3],
    [0.3, 1.5, 2],
    [0.3, 4, 2],
    [0.02, 3, 3],
  ])('gap %s, camera at (%s, 0, %s): the upper one shadows part of the lower', (gap, cx, D) => {
    const s = pair(gap);
    // The shadow of the upper plate on the lower, seen from the camera: a square scaled about it.
    const k = D / (D - gap);
    const overlapX = Math.max(
      0,
      Math.min(0.5, cx + (0.5 - cx) * k) - Math.max(-0.5, cx + (-0.5 - cx) * k),
    );
    const overlapY = Math.max(0, Math.min(0.5, 0.5 * k) - Math.max(-0.5, -0.5 * k));
    expectShare(
      share(s, [camera([cx, 0, D], [0, 0, 0], 60)]),
      (1 + (1 - overlapX * overlapY)) / 2,
      s.samples.n,
    );
  });

  it('from behind: nothing by the front rule, the lower plate with either side counted', () => {
    const s = pair(0.1);
    const below = camera([0, 0, -3], [0, 0, 0], 60);
    expectShare(share(s, [below]), 0, s.samples.n);
    expectShare(share(s, [below], { sides: 'either' }), 0.5, s.samples.n);
  });
});

describe('single sheet', () => {
  const mesh = plate(1, 1, 0, 2);
  const above = camera([0.4, 0.3, 3], [0, 0, 0]);
  const below = camera([0.2, -0.3, -3], [0, 0, 0]);
  const s = setup(mesh);
  const both = setup(mesh, 200_000, true);

  it('from the front', () => expectShare(share(s, [above]), 1, s.samples.n));
  it('from the back', () => expectShare(share(s, [below]), 0, s.samples.n));
  it('from the back, either side counted', () =>
    expectShare(share(s, [below], { sides: 'either' }), 1, s.samples.n));
  it('both sides counted, one camera', () =>
    expectShare(share(both, [above]), 0.5, both.samples.n));
  it('both sides counted, a camera on each', () =>
    expectShare(share(both, [above, below]), 1, both.samples.n));

  it('pixels per unit: enough within a circle under the camera', () => {
    // A picture 1000 pixels high at 90 degrees: 500 pixels to a unit at distance one. At height
    // 3, a point r from the foot is seen at 500 / sqrt(9 + r * r) pixels along its worst way.
    const minDensity = 500 / Math.hypot(3, 0.4);
    const got = share(s, [camera([0, 0, 3], [0, 0, 0], 90, { up: [0, 1, 0] })], {
      minDensity,
      imageHeight: 1000,
    });
    expectShare(got, Math.PI * 0.4 ** 2, s.samples.n);
  });

  it('pixels per unit, orthographic: the slant alone decides', () => {
    // Seen 60 degrees off its normal, a unit takes half the pixels it takes face on.
    const tilted = camera([0, 3 * Math.sin(60 * DEG), 3 * Math.cos(60 * DEG)], [0, 0, 0], 40, {
      orthoHalfHeight: 1,
      up: [0, 0, 1],
    });
    const rule = { imageHeight: 1000 };
    expectShare(share(s, [tilted], { ...rule, minDensity: 249 }), 1, s.samples.n);
    expectShare(share(s, [tilted], { ...rule, minDensity: 251 }), 0, s.samples.n);
  });
});

describe('triangles that are not surface', () => {
  it('a cube with zero-area and non-finite triangles added is still a cube', () => {
    const cube = box(1, [0, 0, 0], 2);
    const base = cube.positions.length / 3;
    const dirty = withTriangles(
      cube,
      [
        0,
        0,
        9,
        0,
        0,
        9,
        0,
        0,
        9,
        5,
        5,
        5,
        6,
        6,
        6,
        7,
        7,
        7,
        Number.NaN,
        0,
        0,
        1,
        Number.NaN,
        0,
        0,
        1,
        Infinity,
      ],
      [
        base,
        base + 1,
        base + 2,
        base + 3,
        base + 4,
        base + 5,
        base + 6,
        base + 7,
        base + 8,
        0,
        0,
        1,
      ],
    );
    const s = setup(dirty);
    expect(s.scene.geometry.degenerate).toBe(3);
    expect(s.scene.geometry.invalid).toBe(1);
    expectShare(share(s, [camera([3, 3, 3], [0, 0, 0])]), 0.5, s.samples.n);
  });
});
