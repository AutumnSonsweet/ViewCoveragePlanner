/** The cameras of a plan as wire frames: where each stands, what it holds, which way is up. */
import { Group, type PerspectiveCamera, Vector3 } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { CameraEntry } from '../app/document.ts';
import { cameraBasis, sub } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';

/** Half the height of a frame's picture, in radii of the model, and the most its depth may be. */
const HALF_HEIGHT = 0.17;
const DEEPEST = 0.6;
const PLAIN = '#3c3c46';
const CHOSEN = '#e08a00';
/** How near to a frame a click still means it, in CSS pixels. */
const REACH = 8;

interface Frame {
  /** The camera's place, then the corners of its picture in turn. */
  points: Vector3[];
  segments: number[];
  target: Vec3;
}

export class CameraFrames {
  readonly object = new Group();
  private frames: Frame[] = [];
  private readonly plain = lines(PLAIN, 1.2);
  private readonly chosen = lines(CHOSEN, 2);
  private readonly sight = lines(CHOSEN, 1.2, true);

  constructor() {
    this.object.add(this.plain, this.chosen, this.sight);
  }

  /** @param middle of the model: the lines are drawn from there, for single precision */
  set(cameras: CameraEntry[], middle: Vector3, radius: number): void {
    this.object.position.copy(middle);
    this.frames = cameras.map((camera) => frameOf(camera, middle, radius));
    this.sight.material.dashSize = this.sight.material.gapSize = radius * 0.06;
    this.select(null);
  }

  select(index: number | null): void {
    const others = this.frames.filter((_, i) => i !== index);
    fill(
      this.plain,
      others.flatMap((frame) => frame.segments),
    );
    const frame = index === null ? undefined : this.frames[index];
    fill(this.chosen, frame?.segments ?? []);
    fill(this.sight, frame ? [...frame.points[0].toArray(), ...frame.target] : []);
    if (frame) this.sight.computeLineDistances();
  }

  resize(width: number, height: number): void {
    for (const { material } of [this.plain, this.chosen, this.sight])
      material.resolution.set(width, height);
  }

  /**
   * The camera drawn at a point of the view, the nearest to the eye if several are.
   * @param blunt for a finger, which covers more than the tip of a cursor
   */
  pick(x: number, y: number, eye: PerspectiveCamera, view: DOMRect, blunt = false): number | null {
    let best: { index: number; far: number; depth: number } | null = null;
    this.frames.forEach((frame, index) => {
      const points = frame.points.map((point) => {
        const p = point.clone().add(this.object.position).project(eye);
        return { x: ((p.x + 1) / 2) * view.width, y: ((1 - p.y) / 2) * view.height, z: p.z };
      });
      if (points.some((p) => p.z > 1 || p.z < -1)) return;
      const [apex, a, b, c, d] = points;
      const far = Math.min(
        ...[
          [a, b, c],
          [a, c, d],
          [apex, a, b],
          [apex, b, c],
          [apex, c, d],
          [apex, d, a],
        ].map((corners) => distanceTo(corners, x, y)),
      );
      if (far > (blunt ? 2 * REACH : REACH)) return;
      if (!best || far < best.far || (far === best.far && apex.z < best.depth))
        best = { index, far, depth: apex.z };
    });
    return (best as { index: number } | null)?.index ?? null;
  }
}

function lines(color: string, width: number, dashed = false) {
  const material = new LineMaterial({ color, linewidth: width, dashed });
  const object = new LineSegments2(new LineSegmentsGeometry(), material);
  object.visible = false;
  object.frustumCulled = false;
  return object;
}

function fill(object: LineSegments2, segments: number[]): void {
  object.visible = segments.length > 0;
  if (segments.length === 0) return;
  object.geometry.dispose();
  object.geometry = new LineSegmentsGeometry();
  object.geometry.setPositions(segments);
}

function frameOf(entry: CameraEntry, middle: Vector3, radius: number): Frame {
  const position = sub(entry.position, middle.toArray());
  const target = sub(entry.target, middle.toArray());
  const basis = cameraBasis({
    position,
    target,
    up: entry.up as Vec3,
    fovY: entry.fov_y,
    aspect: entry.aspect,
  });
  const toTarget = Math.hypot(...target.map((v, k) => v - position[k]));
  const slope = Math.tan((entry.fov_y * Math.PI) / 360);
  const depth = Math.min((HALF_HEIGHT * radius) / slope, DEEPEST * radius, toTarget / 2);
  const y = depth * slope;
  const x = y * entry.aspect;
  const at = (right: number, up: number, forward: number): Vec3 =>
    [0, 1, 2].map(
      (k) => position[k] + basis.right[k] * right + basis.up[k] * up + basis.forward[k] * forward,
    ) as Vec3;
  const corners = [at(-x, y, depth), at(x, y, depth), at(x, -y, depth), at(-x, -y, depth)];
  const segments: number[] = [];
  const line = (a: Vec3, b: Vec3) => segments.push(...a, ...b);
  corners.forEach((corner, k) => {
    line(position, corner);
    line(corner, corners[(k + 1) % 4]);
  });
  line(at(0, y, depth), at(0, -y, depth));
  line(at(-x, 0, depth), at(x, 0, depth));
  // The side that is up.
  line(at(-x * 0.4, y * 1.08, depth), at(0, y * 1.5, depth));
  line(at(0, y * 1.5, depth), at(x * 0.4, y * 1.08, depth));
  return {
    points: [position, ...corners].map((p) => new Vector3(...p)),
    segments,
    target,
  };
}

/** How far a point is from a triangle in the plane; 0 inside. */
function distanceTo(corners: { x: number; y: number }[], x: number, y: number): number {
  let inside = 0;
  let least = Infinity;
  corners.forEach((a, k) => {
    const b = corners[(k + 1) % corners.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    inside += Math.sign(dx * (y - a.y) - dy * (x - a.x));
    const length2 = dx * dx + dy * dy;
    const t =
      length2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length2)) : 0;
    least = Math.min(least, Math.hypot(a.x + t * dx - x, a.y + t * dy - y));
  });
  return Math.abs(inside) === corners.length ? 0 : least;
}
