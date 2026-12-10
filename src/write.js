// pm files are swapped in whole (#344, Fable's finding 12): each is
// written to a temporary file beside it, then renamed over it. A rename within one folder is
// atomic, so a reader (the page's refresh, a hook, another session) sees the old file or the
// new one, never half of one, and a crash mid-write leaves the old file whole.
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function writeWhole(path, text) {
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`);
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, path);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}
