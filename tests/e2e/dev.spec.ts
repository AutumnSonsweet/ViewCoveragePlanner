/** The page as `npm run dev` serves it: module by module, in the order it was written. */
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { Planner } from './page.ts';

let server: ViteDevServer;
test.beforeAll(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
});
test.afterAll(() => server.close());

test('starts from source: the sample and its plan are there', async ({ page }) => {
  const planner = new Planner(page);
  const { port } = server.httpServer!.address() as AddressInfo;
  await planner.open(`http://127.0.0.1:${port}/`);
  await expect(planner.tree).toContainText('marble_bust.glb');
  await expect(planner.row(1)).toBeVisible();
  planner.expectQuiet();
});
