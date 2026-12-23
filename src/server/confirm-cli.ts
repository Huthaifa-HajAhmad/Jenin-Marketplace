import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { openDatabase } from './db/connection';
import { confirmSender } from './services/staff-confirmation';
import { storageSettings } from './settings';

const { DATA_DIR } = storageSettings.parse(process.env);
const resolvedDir = path.resolve(DATA_DIR);
if (!process.env.DATA_DIR) {
  console.warn(`Warning: DATA_DIR is unset; using default directory: ${resolvedDir}`);
} else {
  console.log(`Using DATA_DIR: ${resolvedDir}`);
}
const input = createInterface({ input: process.stdin, output: process.stdout });
console.log('Use only the actual sender number shown on the shop phone. Reject hidden numbers and screenshots.');
const reference = await input.question('Current reference from the incoming message: ');
const sender = await input.question('Visible sender number including country code: ');
const defaultActor = process.env.USERNAME || process.env.USER || 'staff-cli';
const actorInput = (await input.question(`Staff operator name [${defaultActor}]: `)).trim() || defaultActor;
const actor = actorInput === 'admin-bootstrap' ? 'staff-cli' : actorInput;
const note = (await input.question('Short verification note (optional, no personal data): ')).trim() || undefined;
input.close();
const { sqlite } = openDatabase(path.resolve(DATA_DIR, 'jenin.db'));
const matched = confirmSender(sqlite, reference.trim(), sender, new Date(), { actor, note });
sqlite.close();
if (!matched) throw new Error('Number or reference did not match a current request. If WhatsApp shows a different +970/+972 prefix, ask the user to retry with the exact international number.');
console.log('Confirmed. The participant can now sign in from the original browser.');
