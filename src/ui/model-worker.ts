/** The page's side of the worker that holds a model. */
import { type Fault, faultText } from '../app/fault.ts';
import type { PlanRequest } from '../app/request.ts';
import type { Job, OnPart, OnStep } from '../app/session.ts';
import type { Camera } from '../core/camera.ts';
import type { TransparentMode } from '../core/scene.ts';
import { Said, t } from '../text/index.ts';
import type { FromWorker, GivenFile, Opened, Rest, Shades, ToWorker } from '../worker/messages.ts';

const saidOf = (fault: Fault) => new Said(() => faultText(fault));

export class ModelWorker {
  private readonly worker = new Worker(new URL('../worker/session-worker.ts', import.meta.url), {
    type: 'module',
  });
  private next = 1;
  private failed: Said | null = null;
  private onOpening: OnStep = () => {};
  private opening: Waiting<Opened> | null = null;
  private readonly planning = new Map<number, Plan>();
  private readonly clouds = new Map<number, Waiting<Float64Array>>();

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.take(data);
    this.worker.onerror = (event) => {
      event.preventDefault();
      const { message } = event;
      const error = new Said(() => (message ? t.problems.broken(message) : t.problems.noWorker));
      this.failed = error;
      this.opening?.reject(error);
      for (const asked of [this.planning, this.clouds]) {
        for (const waiting of asked.values()) waiting.reject(error);
        asked.clear();
      }
    };
  }

  open(files: GivenFile[], model: number, flip: boolean, onStep: OnStep, shades?: Shades) {
    this.onOpening = onStep;
    return new Promise<Opened>((resolve, reject) => {
      this.opening = { resolve, reject };
      this.send({ type: 'open', files, model, flip, shades });
    });
  }

  /** Whether all that can be worked out ahead has been. */
  warmed = false;

  /** Told how open the surface drawn lies. */
  onLit: (mode: TransparentMode, light: Uint8Array<ArrayBuffer>) => void = () => {};

  /** Has the light worked out, and ahead of it what a plan for this takes. */
  warm(request: PlanRequest | null): void {
    this.send({ type: 'warm', request });
  }

  /** No more of that for now. */
  rest(): void {
    this.send({ type: 'rest' });
  }

  /**
   * Planning, and the way to give it up. `onPart` is told of the draft and the curve; then comes
   * the rest. What is given up comes to `null` at once.
   */
  plan(job: Job, onStep: OnStep, onPart: OnPart) {
    const id = this.next++;
    const rest = new Promise<Rest | null>((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      this.planning.set(id, { resolve, reject, onStep, onPart });
      this.send({ type: 'plan', id, job });
    });
    const cancel = () => {
      const waiting = this.planning.get(id);
      if (!waiting) return;
      this.planning.delete(id);
      this.send({ type: 'cancel', id });
      waiting.resolve(null);
    };
    return { rest, cancel };
  }

  /** Points of the surface these cameras of a plan see, for formats that hold them. */
  cloud(request: PlanRequest, cameras: Camera[]): Promise<Float64Array> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      this.clouds.set(id, { resolve, reject });
      this.send({ type: 'cloud', id, request, cameras });
    });
  }

  close(): void {
    this.worker.terminate();
  }

  private send(message: ToWorker): void {
    this.worker.postMessage(message);
  }

  private take(message: FromWorker): void {
    switch (message.type) {
      case 'step': {
        const { id, step, done, total } = message;
        const tell = id === undefined ? this.onOpening : this.planning.get(id)?.onStep;
        return tell?.(step, done, total);
      }
      case 'drafted':
        return this.planning.get(message.id)?.onPart.draft?.(message.draft);
      case 'compared':
        return this.planning.get(message.id)?.onPart.uniform?.(message.uniform);
      case 'opened':
        return this.opening?.resolve(message);
      case 'lit':
        return this.onLit(message.mode, message.light);
      case 'warmed':
        this.warmed = true;
        return;
      case 'not-opened':
        return this.opening?.reject(saidOf(message.fault));
    }
    const cloud = this.clouds.get(message.id);
    if (cloud) {
      this.clouds.delete(message.id);
      if (message.type === 'clouded') cloud.resolve(message.points);
      else if (message.type === 'failed') cloud.reject(saidOf(message.fault));
      return;
    }
    // Of a plan given up nobody waits for the answer.
    const waiting = this.planning.get(message.id);
    this.planning.delete(message.id);
    if (message.type === 'planned') waiting?.resolve(message.rest);
    else if (message.type === 'cancelled') waiting?.resolve(null);
    else if (message.type === 'failed') waiting?.reject(saidOf(message.fault));
  }
}

interface Waiting<T> {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

interface Plan extends Waiting<Rest | null> {
  onStep: OnStep;
  onPart: OnPart;
}
