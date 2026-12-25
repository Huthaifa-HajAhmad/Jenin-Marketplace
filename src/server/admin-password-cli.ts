import path from 'node:path';
import { text } from 'node:stream/consumers';
import { openDatabase } from './db/connection';
import { passwordProblem, setAdminPassword } from './services/admin-password';
import { ensureBootstrapAdmin } from './services/invitations';
import { storageSettings } from './settings';

/**
 * Sets the password of the main admin (ADMIN_PHONE): the first time, or when nobody can sign in.
 * The password comes from standard input, so it never appears in the list of running commands.
 */
const { DATA_DIR } = storageSettings.parse(process.env);
const phone = process.env.ADMIN_PHONE;
if (!phone) throw new Error('Set ADMIN_PHONE first.');
const password = (await text(process.stdin)).replace(/\r?\n$/, '');
const problem = passwordProblem(password, phone);
if (problem) throw new Error(problem);

const { sqlite } = openDatabase(path.resolve(DATA_DIR, 'jenin.db'));
const { userId } = ensureBootstrapAdmin(sqlite, phone, new Date().toISOString());
await setAdminPassword(sqlite, userId, password);
sqlite.close();
console.log('Password saved. The main admin can now sign in with the phone number and this password.');
