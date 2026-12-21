/** Files handed to the page: chosen in the dialog, or dropped anywhere on the window. */
import type { GivenFile } from '../worker/messages.ts';
import { canPlan, importFiles, openPlan } from './actions.ts';
import { page } from './commands.ts';
import { byId } from './dom.ts';
import { showEvaluate } from './evaluate-dialog.ts';

/** A folder dropped by mistake may hold a whole disk. */
const MOST_FILES = 2000;

export function setUpIntake(): void {
  const input = byId<HTMLInputElement>('file');
  page.pickFiles = () => input.click();
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])].map(given);
    // Emptied, so that the same file can be chosen again.
    input.value = '';
    if (files.length > 0) importFiles(files);
  });

  const plan = byId<HTMLInputElement>('plan-file');
  page.pickPlan = () => plan.click();
  plan.addEventListener('change', () => {
    const file = plan.files?.[0];
    plan.value = '';
    if (file) openPlan(file);
  });

  const drop = byId('drop');
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;
  // Elements under the pointer are entered before the last is left: the count tells when the
  // window itself is.
  let inside = 0;
  addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    inside++;
    drop.hidden = false;
  });
  addEventListener('dragleave', (event) => {
    if (!hasFiles(event)) return;
    inside = Math.max(0, inside - 1);
    drop.hidden = inside === 0;
  });
  addEventListener('dragover', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  addEventListener('drop', async (event) => {
    inside = 0;
    drop.hidden = true;
    if (!hasFiles(event) || !event.dataTransfer) return;
    event.preventDefault();
    const files = await dropped(event.dataTransfer);
    // Files of cameras on their own are for the model that is open.
    const cameras = files.every(({ path }) =>
      /(?<!\.vcp)\.json$|(cameras|images)\.txt$/i.test(path),
    );
    if (cameras && files.length > 0 && canPlan()) showEvaluate(files.map(({ file }) => file));
    else importFiles(files);
  });
}

function given(file: File): GivenFile {
  return { path: file.webkitRelativePath || file.name, size: file.size, file };
}

/** The files dropped, with those in folders. */
async function dropped(data: DataTransfer): Promise<GivenFile[]> {
  // The items are gone once the event is over: all are taken before any is read.
  const items = [...data.items].map((item) => ({
    entry: item.webkitGetAsEntry?.(),
    file: item.getAsFile(),
  }));
  const out: GivenFile[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (out.length >= MOST_FILES) return;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      out.push({ path: entry.fullPath.replace(/^\//, ''), size: file.size, file });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      // A folder is read a hundred entries at a time, until there are none.
      const some = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (some.length === 0) return;
      for (const each of some) await walk(each);
    }
  };
  for (const { entry, file } of items) {
    // What cannot be read in a folder is left out; a glTF that needs it will say so.
    if (entry?.isDirectory) await walk(entry).catch(() => {});
    else if (file) out.push(given(file));
  }
  return out;
}
