import path from 'node:path';
import { serve } from '@hono/node-server';
import { LocalDiskImageStorage } from './adapters/image-storage';
import { DevPhoneVerificationAdapter, StaffChallengePhoneAdapter } from './adapters/phone-verification';
import { VapidWebPushAdapter } from './adapters/web-push';
import { openDatabase } from './db/connection';
import { createApp } from './http/app';
import { ensureBootstrapAdmin } from './services/invitations';
import { describeError, logFailure } from './error-log';
import { markInterruptedPayments } from './services/payment-review';
import { runMaintenance } from './services/maintenance';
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
  defaultParcelDeliveryFeeAgorot,
  defaultBankTransferFeeAgorot,
  inspectionDecisionHours,
  inspectionCompletionHours,
  acceptedOfferCheckoutHours,
  returnWindowHours,
  merchantReturnWindowHours,
  vapidPublicKey,
  vapidPrivateKey,
  vapidSubject,
  maintenanceToken,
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
markInterruptedPayments(sqlite);
const otpProvider = staffWhatsapp
  ? new StaffChallengePhoneAdapter()
  : new DevPhoneVerificationAdapter({
      isProduction: process.env.NODE_ENV === 'production',
    });
const imageStorage = new LocalDiskImageStorage(uploadsDir);
const pushProvider =
  vapidPublicKey && vapidPrivateKey && vapidSubject
    ? new VapidWebPushAdapter({ publicKey: vapidPublicKey, privateKey: vapidPrivateKey, subject: vapidSubject })
    : undefined;

const runPeriodicMaintenance = () => {
  void runMaintenance({ db, sqlite, imageStorage, pushProvider, uploadsDir }, new Date()).catch((err) => {
    logFailure('maintenance_failed', describeError(err));
  });
};
runPeriodicMaintenance();
setInterval(runPeriodicMaintenance, 60 * 60 * 1000).unref();

const app = createApp({
  db,
  sqlite,
  otpProvider,
  imageStorage,
  pushProvider,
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
    defaultParcelDeliveryFeeAgorot,
    defaultBankTransferFeeAgorot,
    inspectionDecisionHours,
    inspectionCompletionHours,
    acceptedOfferCheckoutHours,
    returnWindowHours,
    merchantReturnWindowHours,
    vapidPublicKey,
    maintenanceToken,
    enableLazyMaintenance: true,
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
