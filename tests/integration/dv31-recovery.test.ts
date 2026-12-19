import { expect, it, onTestFinished } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/server/db/connection';
import { snapshot, checkRecovery } from '../../src/server/recovery';

it('only reports a recent recoverable snapshot as healthy', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-check-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  openDatabase(path.join(data, 'jenin.db')).sqlite.close();
  await expect(checkRecovery(root)).rejects.toThrow('Missing');
  const directory = await snapshot(data, root);
  await expect(checkRecovery(root)).resolves.toBe(directory);
  await expect(checkRecovery(root, Date.now() + 26 * 3600000)).rejects.toThrow('overdue');
  fs.appendFileSync(path.join(directory, 'jenin.db'), 'damage');
  await expect(checkRecovery(root)).rejects.toThrow('mismatch');
});
