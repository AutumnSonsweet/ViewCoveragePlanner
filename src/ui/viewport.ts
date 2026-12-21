/** The 3D view: the model coloured by how many cameras see it, and the cameras as wire frames. */
import {
  BufferAttribute,
  BufferGeometry,
  GLSL3,
  GridHelper,
  type LineBasicMaterial,
  Mesh,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DisplayMesh } from '../app/display.ts';
import type { CameraEntry, ModelInfo } from '../app/document.ts';
import type { Region } from '../app/region.ts';
import type { Places } from '../app/session.ts';
import type { Camera } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import { CameraFrames } from './camera-frames.ts';
import { type Lens, lensOf } from './lens.ts';
import { rgb, setLight, surfaceMaterial } from './surface.ts';

const FOV = 35;
/** How far off the view starts, in radii of the model: the cameras around it are in view. */
const HOME_DISTANCE = 5.7;
/** Degrees round from the front, and up. */
const HOME = [32, 18];
const TURN_MS = 350;
/** Round the picture of a camera: its colour, and how wide at least. */
const GROUND = '#d4d4d4';
const MARGIN = 12;
/** And below it, for the line on what the camera is. */
const CAPTION = 32;

const MARK_VERTEX = `
uniform float size;
uniform float pixels;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  // Towards the eye by its own size, clear of the surface it lies on.
  p.xyz *= 1.0 - size / length(p.xyz);
  gl_Position = projectionMatrix * p;
  gl_PointSize = max(size * pixels / gl_Position.w, 2.0);
}`;
const MARK_FRAGMENT = `
precision highp float;
uniform vec3 tint;
out vec4 colour;
void main() {
  if (length(gl_PointCoord - 0.5) > 0.5) discard;
  colour = vec4(tint, 1.0);
}`;

export interface Mark {
  places: Places;
  colour: string;
  /** How far apart the samples of the surface are. */
  spacing: number;
  /** Shown through what is in front of them. */
  through: boolean;
}

export class Viewport {
  private readonly host: HTMLElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 100);
  private controls: OrbitControls;
  private readonly model: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly marks: Points<BufferGeometry, ShaderMaterial>;
  private readonly frames = new CameraFrames();
  private grid: GridHelper | null = null;
  private center = new Vector3();
  private radius = 1;
  private floor = 0;
  private up: 'y' | 'z' = 'y';
  private showFrames = true;
  private showGrid = true;
  /** The camera looked through, in place of the view round the model. */
  private through: { lens: Lens; aspect: number } | null = null;
  private asked = 0;
  private turning = 0;
  /** Where the small pictures are drawn. */
  private aside: WebGLRenderTarget | null = null;
  /** When the view was drawn last. */
  drawnAt = 0;
  /** Told after each frame, for measuring. */
  onFrame: (() => void) | null = null;
  /** Told when what the cameras see is not as it was. */
  onChange: (() => void) | null = null;

  /** @throws when the browser has no WebGL 2 */
  constructor(host: HTMLElement, pick: (camera: number | null) => void) {
    this.host = host;
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor('#ffffff');
    host.append(this.renderer.domElement);

    this.model = new Mesh(new BufferGeometry(), surfaceMaterial());
    this.marks = new Points(
      new BufferGeometry(),
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: MARK_VERTEX,
        fragmentShader: MARK_FRAGMENT,
        uniforms: { size: { value: 1 }, pixels: { value: 1 }, tint: { value: rgb('#000') } },
      }),
    );
    for (const object of [this.model, this.marks]) {
      object.visible = false;
      object.frustumCulled = false;
      this.scene.add(object);
    }
    this.scene.add(this.frames.object);
    this.controls = this.makeControls();
    this.listen(pick);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.renderer.domElement.addEventListener('webglcontextrestored', () => this.change());
  }

  /** @param stay keep the view where it is */
  setModel(display: DisplayMesh, info: ModelInfo, up: 'y' | 'z', stay: boolean): void {
    const { geometry } = this.model;
    geometry.dispose();
    const fresh = new BufferGeometry();
    fresh.setAttribute('position', new BufferAttribute(display.positions, 3));
    fresh.setAttribute('shade', new BufferAttribute(display.normals, 4, true));
    this.model.geometry = fresh;
    this.model.visible = true;
    // What is drawn is close to the model: single precision is for its shape, not its place.
    for (const object of [this.model, this.marks]) object.position.set(...display.origin);
    this.center = new Vector3(...info.center);
    this.radius = info.radius;
    if (!stay) this.setUp(up, info);
    this.change();
  }

  /** What colours the corners drawn; see `coverOf`. */
  setCover(cover: Uint8Array<ArrayBuffer>): void {
    this.model.geometry.setAttribute('cover', new BufferAttribute(cover, 4, true));
    this.change();
  }

  /** How open the corners drawn lie; see `lightOf`. */
  setLight(light: Uint8Array<ArrayBuffer>): void {
    setLight(this.model.geometry, light);
    this.change();
  }

  setColoured(coloured: boolean, oneSided: boolean): void {
    const { uniforms } = this.model.material;
    if (uniforms.oneSided.value === oneSided && uniforms.coloured.value === Number(coloured))
      return;
    uniforms.oneSided.value = oneSided;
    uniforms.coloured.value = Number(coloured);
    this.change();
  }

  /**
   * The model for another renderer, coloured by how many cameras see it or plain. It shares the
   * arrays with the view.
   */
  surface(coloured: boolean): Mesh {
    const { geometry, material } = this.model;
    const shared = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes))
      shared.setAttribute(name, attribute);
    const mesh = new Mesh(shared, surfaceMaterial());
    mesh.material.uniforms.coloured.value = coloured ? 1 : 0;
    mesh.material.uniforms.oneSided.value = material.uniforms.oneSided.value;
    mesh.frustumCulled = false;
    mesh.position.copy(this.model.position);
    return mesh;
  }

  setUp(up: 'y' | 'z', info: ModelInfo): void {
    const axis = up === 'y' ? 1 : 2;
    this.floor = info.bounds.min[axis];
    if (up !== this.up) {
      this.up = up;
      this.controls.dispose();
      this.controls = this.makeControls();
    }
    this.grid?.dispose();
    if (this.grid) this.scene.remove(this.grid);
    const grid = new GridHelper(8 * this.radius, 16, '#bdbdbd', '#d9d9d9');
    if (up === 'z') grid.rotation.x = Math.PI / 2;
    grid.position.copy(this.center);
    grid.position.setComponent(axis, this.floor - 0.002 * this.radius);
    (grid.material as LineBasicMaterial).depthWrite = false;
    this.grid = grid;
    this.scene.add(grid);
    this.reset(false);
  }

  setCameras(cameras: CameraEntry[]): void {
    this.frames.set(cameras, this.center, this.radius);
    this.draw();
  }

  select(camera: number | null): void {
    this.frames.select(camera);
    this.draw();
  }

  /** The picture a camera takes, in place of the view round the model; `null`: that view. */
  lookThrough(camera: Camera | null): void {
    this.through = camera && { lens: lensOf(camera, this.sphere()), aspect: camera.aspect };
    this.controls.enabled = camera === null;
    this.host.classList.remove('over-camera');
    this.draw();
  }

  private sphere(): { center: Vec3; radius: number } {
    const { x, y, z } = this.center;
    return { center: [x, y, z], radius: this.radius };
  }

  show(what: { cameras: boolean; grid: boolean }): void {
    this.showFrames = what.cameras;
    this.showGrid = what.grid;
    this.draw();
  }

  /** Marks places on the model, the rest faded, and turns the view to them; `null`: none. */
  mark(what: Mark | null): void {
    const { marks, model } = this;
    if (!what && !marks.visible) return;
    marks.geometry.dispose();
    marks.geometry = new BufferGeometry();
    marks.visible = what !== null;
    model.material.uniforms.faded.value = what ? 0.75 : 0;
    if (what) {
      const { places, colour, spacing, through } = what;
      marks.geometry.setAttribute('position', new BufferAttribute(places.positions, 3));
      marks.material.uniforms.tint.value = rgb(colour);
      marks.material.uniforms.size.value = spacing * 2;
      marks.material.depthTest = !through;
      marks.material.needsUpdate = true;
      this.turnTo(places.region);
    }
    this.change();
  }

  reset(animate = true): void {
    this.lookFrom(HOME[0], HOME[1], animate);
  }

  /** The whole model from an azimuth and elevation, in degrees. */
  lookFrom(azimuth: number, elevation: number, animate = true): void {
    const a = (azimuth * Math.PI) / 180;
    const e = (elevation * Math.PI) / 180;
    const direction = this.world(Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e));
    this.moveTo(this.center, direction, HOME_DISTANCE * this.radius, animate);
  }

  private turnTo({ center, normal, radius }: Region): void {
    const target = new Vector3(...center);
    const direction = new Vector3(...normal);
    // Seen a little from the side the view is on already: straight down the axis the picture
    // would spin, and depth does not show.
    const now = this.camera.position.clone().sub(this.controls.target).normalize();
    const axis = this.up === 'y' ? 1 : 2;
    now.setComponent(axis, 0).normalize();
    direction.addScaledVector(now, 0.45).normalize();
    const distance = Math.max(radius * 3.4, this.radius * 1.2);
    this.moveTo(target, direction, distance, true);
  }

  private moveTo(target: Vector3, direction: Vector3, distance: number, animate: boolean): void {
    cancelAnimationFrame(this.turning);
    const fromTarget = this.controls.target.clone();
    const from = this.camera.position.clone().sub(fromTarget);
    const fromDistance = from.length();
    from.normalize();
    const place = (t: number) => {
      this.controls.target.lerpVectors(fromTarget, target, t);
      const d = t === 1 ? direction : slerp(from, direction, t);
      const at = t === 1 ? distance : fromDistance * (distance / fromDistance) ** t;
      this.camera.position.copy(this.controls.target).addScaledVector(d, at);
      this.controls.update();
      this.draw();
    };
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || still || fromDistance === 0) return place(1);
    const start = performance.now();
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / TURN_MS);
      place(1 - (1 - t) ** 3);
      if (t < 1) this.turning = requestAnimationFrame(tick);
    };
    this.turning = requestAnimationFrame(tick);
  }

  /** A direction by what lies right, ahead and up of the model's front. */
  private world(right: number, front: number, up: number): Vector3 {
    return this.up === 'y' ? new Vector3(right, up, front) : new Vector3(front, right, up);
  }

  private makeControls(): OrbitControls {
    this.camera.up.set(0, this.up === 'y' ? 1 : 0, this.up === 'z' ? 1 : 0);
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.zoomSpeed = 1.4;
    controls.addEventListener('change', () => this.draw());
    controls.addEventListener('start', () => cancelAnimationFrame(this.turning));
    return controls;
  }

  /** A press that does not move picks; one that does turns the view. */
  private listen(pick: (camera: number | null) => void): void {
    const canvas = this.renderer.domElement;
    let pressed: { x: number; y: number } | null = null;
    const at = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      return this.showFrames && !this.through
        ? this.frames.pick(
            event.clientX - box.x,
            event.clientY - box.y,
            this.camera,
            box,
            event.pointerType === 'touch',
          )
        : null;
    };
    canvas.addEventListener('pointerdown', (event) => {
      // With a second finger down it is a pinch.
      pressed =
        event.button === 0 && event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
    });
    canvas.addEventListener('pointermove', (event) => {
      if (event.buttons === 0) this.host.classList.toggle('over-camera', at(event) !== null);
    });
    canvas.addEventListener('pointerup', (event) => {
      if (
        pressed &&
        !this.through &&
        Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <
          (event.pointerType === 'touch' ? 10 : 5)
      )
        pick(at(event));
      pressed = null;
    });
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (width === 0 || height === 0) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.frames.resize(width, height);
    // Drawn at once: a canvas is blank from being sized until it is drawn again.
    this.render();
  }

  private change(): void {
    this.draw();
    this.onChange?.();
  }

  /** Draws in the next frame, once however often it is asked. */
  draw(): void {
    this.asked ||= requestAnimationFrame(() => this.render());
  }

  private render(): void {
    cancelAnimationFrame(this.asked);
    this.asked = 0;
    if (this.through) this.renderThrough(this.through);
    else this.renderAround();
    this.drawnAt = performance.now();
    this.onFrame?.();
  }

  /** The picture as large as fits, on a ground that shows where it ends. */
  private renderThrough({ lens, aspect }: { lens: Lens; aspect: number }): void {
    const { renderer, host } = this;
    const { clientWidth: w, clientHeight: h } = host;
    const room = h - MARGIN - CAPTION;
    const width = Math.max(1, Math.round(Math.min(w - 2 * MARGIN, room * aspect)));
    const height = Math.max(1, Math.round(width / aspect));
    const place = new Vector4((w - width) >> 1, CAPTION + ((room - height) >> 1), width, height);
    renderer.setClearColor(GROUND);
    renderer.clear();
    renderer.setClearColor('#ffffff');
    renderer.setViewport(place);
    renderer.setScissor(place);
    renderer.setScissorTest(true);
    this.renderLens(lens, height * renderer.getPixelRatio());
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
  }

  /** The model as a camera sees it, and nothing else. @param height of the picture, in pixels */
  private renderLens(lens: Lens, height: number): void {
    this.frames.object.visible = false;
    if (this.grid) this.grid.visible = false;
    this.marks.material.uniforms.pixels.value = (height / 2) * lens.projectionMatrix.elements[5];
    this.renderer.render(this.scene, lens);
  }

  /**
   * The picture that `lookThrough` shows of a camera, this many pixels large: from the same
   * renderer, beside its canvas. One at a time. @throws when the graphics card gives none
   */
  async picture(camera: Camera, width: number, height: number): Promise<ImageData> {
    const { renderer } = this;
    this.aside ??= new WebGLRenderTarget(width, height, { samples: 4 });
    this.aside.setSize(width, height);
    renderer.setRenderTarget(this.aside);
    this.renderLens(lensOf(camera, this.sphere()), height);
    renderer.setRenderTarget(null);
    const upsideDown = new Uint8Array(4 * width * height);
    await renderer.readRenderTargetPixelsAsync(this.aside, 0, 0, width, height, upsideDown);
    const picture = new ImageData(width, height);
    for (let y = 0; y < height; y++) {
      const from = 4 * width * (height - 1 - y);
      picture.data.set(upsideDown.subarray(from, from + 4 * width), 4 * width * y);
    }
    return picture;
  }

  private renderAround(): void {
    const { camera, controls, renderer } = this;
    const distance = camera.position.distanceTo(controls.target);
    camera.near = distance * 0.01;
    camera.far = distance + 14 * this.radius;
    camera.updateProjectionMatrix();
    if (this.grid) {
      // From below, the floor would be drawn over the model.
      const height = this.up === 'y' ? camera.position.y : camera.position.z;
      this.grid.visible = this.showGrid && height > this.floor;
    }
    this.marks.material.uniforms.pixels.value =
      (renderer.domElement.height / 2) * camera.projectionMatrix.elements[5];
    this.frames.object.visible = this.showFrames;
    renderer.render(this.scene, camera);
  }
}

function slerp(a: Vector3, b: Vector3, t: number): Vector3 {
  const angle = a.angleTo(b);
  if (angle < 1e-4) return b.clone();
  // Opposite directions leave the way round open: over a third one that is neither.
  const axis = new Vector3().crossVectors(a, b);
  if (axis.lengthSq() < 1e-8) axis.set(0.3, 1, 0.2).cross(a);
  return a.clone().applyAxisAngle(axis.normalize(), angle * t);
}
