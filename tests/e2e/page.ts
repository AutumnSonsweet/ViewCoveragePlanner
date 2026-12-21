/** What the tests do on the page, in the words of its user. */
import { expect, type Page } from '@playwright/test';

export class Planner {
  readonly page: Page;
  private readonly errors: string[] = [];
  /** How many times the progress bar had come up when a planning was last waited for. */
  private bars = 0;

  constructor(page: Page) {
    this.page = page;
    page.on('pageerror', (error) => this.errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') this.errors.push(message.text());
    });
  }

  /** Opens the page and waits for the sample and its plan. */
  async open(url = './'): Promise<void> {
    // The results as the worker sends them, for comparing with the command line; and a way to
    // hold back what comes after the draft.
    await this.page.addInitScript(() => {
      const outcomes: unknown[] = [];
      const held: (() => void)[] = [];
      let hold = false;
      const holdBack = (on: boolean) => {
        hold = on;
        if (!on) for (const send of held.splice(0)) send();
      };
      // A quick plan can show the bar and take it away before a test looks: count its showings.
      let bars = 0;
      document.addEventListener('DOMContentLoaded', () => {
        const bar = document.getElementById('progress');
        if (!bar) return;
        let shown = !bar.hidden;
        new MutationObserver(() => {
          if (!bar.hidden && !shown) bars++;
          shown = !bar.hidden;
        }).observe(bar, { attributes: true, attributeFilter: ['hidden'] });
      });
      Object.assign(window, { outcomes, holdBack });
      Object.defineProperty(window, 'bars', { get: () => bars });
      const Plain = window.Worker;
      window.Worker = class extends Plain {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', (event) => {
            const { data } = event;
            if (hold && (data.type === 'compared' || data.type === 'planned')) {
              event.stopImmediatePropagation();
              held.push(() => this.dispatchEvent(new MessageEvent('message', { data })));
              return;
            }
            if (data.type === 'planned') outcomes.push(data.rest.document);
          });
        }
      };
    });
    await this.page.goto(url);
    await expect(this.big).toHaveText('88.7%');
    this.bars = await this.shownBars();
  }

  private shownBars(): Promise<number> {
    return this.page.evaluate(() => (window as unknown as { bars: number }).bars);
  }

  get big() {
    return this.page.locator('.big');
  }
  get start() {
    return this.page.locator('#start');
  }
  get progress() {
    return this.page.locator('#progress');
  }
  get note() {
    return this.page.locator('#note');
  }
  get tip() {
    return this.page.locator('#tip');
  }
  get tree() {
    return this.page.locator('#tree');
  }
  cause(name: string) {
    return this.page.locator('.cause', { hasText: name });
  }
  row(camera: number) {
    return this.page.locator(`#table tr[data-camera="${camera - 1}"]`);
  }
  field(name: string) {
    return this.page.locator(`[data-field="${name}"] input`);
  }

  async import(...files: { name: string; bytes: Uint8Array }[]): Promise<void> {
    await this.page.locator('#file').setInputFiles(
      files.map(({ name, bytes }) => ({
        name,
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(bytes),
      })),
    );
  }

  /** Waits for the planning under way, to the last of what it finds. */
  async planned(): Promise<void> {
    await expect.poll(() => this.shownBars()).toBeGreaterThan(this.bars);
    this.bars = await this.shownBars();
    await expect(this.progress).toBeHidden({ timeout: 90_000 });
    await expect(this.page.locator('#result')).not.toContainText('正在统计', { timeout: 90_000 });
  }

  /** Keeps what comes after the draft of a plan from the page, or lets it have it. */
  holdBack(on: boolean): Promise<void> {
    return this.page.evaluate(
      (hold) => (window as unknown as { holdBack(on: boolean): void }).holdBack(hold),
      on,
    );
  }

  /** The last result, as the worker sent it. */
  outcome(): Promise<unknown> {
    return this.page.evaluate(() => (window as unknown as { outcomes: unknown[] }).outcomes.at(-1));
  }

  /** Nothing went wrong that the page did not say. @param but what comes of the test itself */
  expectQuiet(but?: RegExp): void {
    expect(this.errors.filter((error) => !but?.test(error))).toEqual([]);
  }
}
