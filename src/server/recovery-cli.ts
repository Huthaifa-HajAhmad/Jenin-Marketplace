import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkRecovery, snapshot } from './recovery';
import { storageSettings } from './settings';

const [action, destination] = process.argv.slice(2);
if (!destination || !path.isAbsolute(destination)) throw new Error('Supply an absolute private backup directory.');
if (action === 'check') {
  console.log('Verified recovery from', await checkRecovery(destination));
} else if (action === 'once' || action === 'daily') {
  const data = path.resolve(storageSettings.parse(process.env).DATA_DIR);
  do {
    const next = Date.now() + 24 * 3600000;
    console.log('Verified snapshot and restore', await snapshot(data, destination));
    if (action === 'daily') await delay(Math.max(0, next - Date.now()));
  } while (action === 'daily');
} else {
  throw new Error('Choose once, daily or check.');
}
