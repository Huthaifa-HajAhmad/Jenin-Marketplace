import { purgeExpiredAuth } from './services/auth-service';
import { archiveExpiredListings } from './services/inventory-service';
import { processNotificationQueue } from './services/notification-queue-service';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { LocalDiskImageStorage } from './adapters/image-storage';
import { DevPhoneVerificationAdapter, StaffChallengePhoneAdapter } from './adapters/phone-verification';
import { openDatabase } from './db/connection';
import { createApp } from './http/app';
import { ensureBootstrapAdmin } from './services/invitations';
import { serverSettings } from './settings';

const {
  hostname,
  port,
  dataDir,
  trustProxy,
  trustedOrigins,
  inviteOnly,
  staffWhatsapp,
  pilotPayments,
  adminPhone,
  adminBootstrapToken,
  whatsappWebhookVerifyToken,
  whatsappAppSecret,
  whatsappAccessToken,
  whatsappPhoneNumberId,
} = serverSettings(
  process.argv.includes('--check-production') ? { ...process.env, NODE_ENV: 'production' } : process.env,
);
if (process.argv.includes('--check-production')) {
  console.log('Production configuration OK.');
  process.exit(0);
}
const dbPath = path.join(dataDir, 'jenin.db');
const uploadsDir = path.join(dataDir, 'uploads');
const webDistDir = path.resolve('dist/web');

const { sqlite, db } = openDatabase(dbPath);
if (adminPhone) {
  ensureBootstrapAdmin(sqlite, adminPhone, new Date().toISOString());
}
const runPeriodicMaintenance = () => {
  const now = new Date();
  purgeExpiredAuth(sqlite, now);
  archiveExpiredListings(sqlite, now.toISOString());
  processNotificationQueue(sqlite, now);
};
runPeriodicMaintenance();
setInterval(runPeriodicMaintenance, 60 * 60 * 1000).unref();
const otpProvider = staffWhatsapp
  ? new StaffChallengePhoneAdapter()
  : new DevPhoneVerificationAdapter({
      isProduction: process.env.NODE_ENV === 'production',
    });
const imageStorage = new LocalDiskImageStorage(uploadsDir);

const app = createApp({
  db,
  sqlite,
  otpProvider,
  imageStorage,
  webDistDir,
  config: {
    trustProxy,
    trustedOrigins,
    inviteOnly,
    staffWhatsapp,
    staffReceipts: Boolean(staffWhatsapp),
    pilotPayments,
    adminPhone,
    adminBootstrapToken,
    whatsappWebhookVerifyToken,
    whatsappAppSecret,
    whatsappAccessToken,
    whatsappPhoneNumberId,
    dataDir,
  },
});

serve(
  {
    fetch: app.fetch,
    hostname,
    port,
  },
  (info) => {
    const mode = staffWhatsapp
      ? `staff confirmation, ${pilotPayments ?? 'cash_and_bank'}`
      : (inviteOnly ? 'invitation test' : 'open browsing') + ', visible test codes';
    console.log(`Jenin Marketplace API listening on http://${hostname}:${info.port} (${mode})`);
  },
);
