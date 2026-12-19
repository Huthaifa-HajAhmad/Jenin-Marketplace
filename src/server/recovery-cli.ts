import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkRecovery, snapshot } from './recovery';
import { storageSettings } from './settings';

const [action, target] = process.argv.slice(2);
if (!target || !path.isAbsolute(target)) throw new Error('Supply an absolute private backup directory.');
const data = path.resolve(storageSettings.parse(process.env).DATA_DIR);
const destination = fs.realpathSync(target);
const project = path.resolve(import.meta.dirname, '../..');
for (const base of [project, path.join(project, 'dist/web'), data, path.join(data, 'uploads')]) {
  if (!fs.existsSync(base)) continue;
  const relative = path.relative(fs.realpathSync(base), destination);
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) {
    throw new Error('Unsafe backup directory. Choose private storage outside the project and data directory.');
  }
}
if (action === 'check') {
  console.log('Verified recovery from', await checkRecovery(destination));
} else if (action === 'once' || action === 'daily') {
  do {
    const next = Date.now() + 24 * 3600000;
    console.log('Verified snapshot and restore', await snapshot(data, destination));
    if (action === 'daily') await delay(Math.max(0, next - Date.now()));
  } while (action === 'daily');
} else {
  throw new Error('Choose once, daily or check.');
}
