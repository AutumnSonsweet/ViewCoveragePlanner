/** Files of text the page is given besides models: cameras, and plans. */
import type { CameraText } from '../export/read.ts';
import { Said, t } from '../text/index.ts';

/** Far more than any of them: one over it is something else. */
const MOST_BYTES = 64 * 2 ** 20;

/** @throws Said */
export function readTexts(files: File[]): Promise<CameraText[]> {
  return Promise.all(
    files.map(async (file) => {
      if (file.size > MOST_BYTES) throw new Said(() => t.problems.notCameras);
      const text = await file.text().catch(() => {
        throw new Said(() => t.problems.unreadable);
      });
      return { name: file.name, text };
    }),
  );
}
