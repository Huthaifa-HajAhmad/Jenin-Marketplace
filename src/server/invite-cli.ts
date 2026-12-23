import path from 'node:path';
import { openDatabase } from './db/connection';
import { deleteAccount } from './services/account-deletion';
import { issueInvite, lookupInvite, revokeInvite } from './services/invitations';
import { storageSettings } from './settings';

const [command, value, flag] = process.argv.slice(2);
const commands = new Set(['issue', 'revoke', 'lookup', 'delete-user']);
if (!value || !command || !commands.has(command)) {
  throw new Error(
    'Use pnpm invite issue <site origin>, revoke <invitation ID>, lookup <phone>, or delete-user <phone> --confirm',
  );
}
if (command === 'issue' && process.env.INVITE_ONLY !== 'true') {
  throw new Error('Set INVITE_ONLY=true in both the server and invitation terminals.');
}
if (command === 'delete-user' && flag !== '--confirm') {
  throw new Error('Pass --confirm after verifying the requester identity and checking open transactions.');
}
const { DATA_DIR } = storageSettings.parse(process.env);
const resolvedDir = path.resolve(DATA_DIR);
if (!process.env.DATA_DIR) {
  console.warn(`Warning: DATA_DIR is unset; using default directory: ${resolvedDir}`);
} else {
  console.log(`Using DATA_DIR: ${resolvedDir}`);
}
const { sqlite } = openDatabase(path.resolve(DATA_DIR, 'jenin.db'));
if (command === 'issue') {
  const url = new URL(value);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) {
    throw new Error('Use HTTPS or a local test server at 127.0.0.1.');
  }
  const { id, token } = issueInvite(sqlite);
  console.log('Keep this ID for removal:', id);
  console.log(url.origin + '/auth#invite=' + token);
} else if (command === 'revoke') {
  if (!revokeInvite(sqlite, value)) throw new Error('Invitation not found.');
  console.log('Access removed.');
} else if (command === 'lookup') {
  const found = lookupInvite(sqlite, value);
  if (!found) throw new Error('No user found for that phone number.');
  console.log(JSON.stringify({
    userId: found.userId,
    role: found.role,
    aliasName: found.aliasName,
    phoneE164: found.phoneE164,
    invitationId: found.invitationId,
    access: found.invitationId ? 'invited' : 'revoked_or_uninvited',
  }, null, 2));
} else {
  const found = lookupInvite(sqlite, value);
  if (!found) throw new Error('No user found for that phone number.');
  if (found.role !== 'user') throw new Error('Staff/admin accounts require manual review and cannot be deleted here.');
  if (!deleteAccount(sqlite, found.userId, new Date().toISOString())) {
    throw new Error('Deletion blocked: account has pending applications, open transactions, holds, or balances.');
  }
  console.log('Account deleted and phone redacted from confirmation audit:', found.userId);
}
sqlite.close();
