import { isIP } from 'node:net';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { wholeNumber } from '../shared/contracts/zod3-behaviour';
import { parsePalestinePhone } from '../shared/arabic/normalize';
import { validateVapidKeyPair } from './adapters/web-push';

export type PilotPaymentsMode = 'cash_only' | 'cash_and_bank' | 'rehearsal';

const origin = z.string().trim().refine(value => {
  const url = URL.parse(value);
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
    && url.pathname === '/' && !url.search && !url.hash;
}, 'Expected an HTTP or HTTPS origin without credentials or a path').transform(value => new URL(value).origin);

export const storageSettings = z.object({
  DATA_DIR: z.string().trim().min(1).default('data'),
});

const environment = storageSettings.extend({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.string().regex(/^\d+$/).default('3001').transform(Number).pipe(z.number().max(65535)),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  INVITE_ONLY: z.enum(['true', 'false']).default('false'),
  GOOGLE_CLIENT_ID: z.string().regex(/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/).optional(),
  STAFF_WHATSAPP: z.string().regex(/^97[02]5[69][0-9]{7}$/).optional(),
  PILOT_PAYMENTS: z.enum(['cash_only', 'cash_and_bank', 'rehearsal']).optional(),
  ADMIN_PHONE: z.string().trim().min(1).optional(),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().trim().min(8).optional(),
  WHATSAPP_APP_SECRET: z.string().trim().min(16).optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().trim().min(16).optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().trim().min(3).optional(),
  DEFAULT_PARCEL_DELIVERY_FEE_AGOROT: z.string().regex(/^\d+$/).transform(Number).pipe(wholeNumber().min(0).max(100_000)).optional(),
  DEFAULT_BANK_TRANSFER_FEE_AGOROT: z.string().regex(/^\d+$/).transform(Number).pipe(wholeNumber().min(0).max(50_000)).optional(),
  INSPECTION_DECISION_HOURS: z.string().regex(/^\d+$/).transform(Number).pipe(wholeNumber().min(1).max(168)).optional(),
  INSPECTION_COMPLETION_HOURS: z.string().regex(/^\d+$/).transform(Number).pipe(wholeNumber().min(1).max(336)).optional(),
  ACCEPTED_OFFER_CHECKOUT_HOURS: z.string().regex(/^\d+$/).transform(Number).pipe(wholeNumber().min(1).max(168)).optional(),
  RETURN_WINDOW_HOURS: z.string().regex(/^\d+$/).transform(Number).pipe(wholeNumber().min(1).max(336)).optional(),
  MERCHANT_RETURN_WINDOW_HOURS: z.string().regex(/^\d+$/).transform(Number).pipe(wholeNumber().min(1).max(336)).optional(),
  VAPID_PUBLIC_KEY: z.string().trim().min(40).optional(),
  VAPID_PRIVATE_KEY: z.string().trim().min(30).optional(),
  VAPID_SUBJECT: z.string().trim().refine(
    (v) => v.startsWith('mailto:') || v.startsWith('https://'),
    'VAPID_SUBJECT must start with mailto: or https://',
  ).optional(),
  MAINTENANCE_TOKEN: z.string().trim().min(16, 'Use at least 16 characters for MAINTENANCE_TOKEN').optional(),
  DEV_OTP_VISIBLE: z.enum(['true', 'false']).optional(),
  TRUSTED_ORIGINS: z.string().transform(value => value.split(',')).pipe(z.array(origin)).optional(),
  ALLOW_DEV_SEED: z.enum(['true', 'false']).optional(),
});

export function serverSettings(env: NodeJS.ProcessEnv) {
  const parsed = environment.safeParse(env);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map(issue => issue.path.join('.') + ' — ' + issue.message).join('\n'));
  }
  const settings = parsed.data;
  const parsedAdmin = settings.ADMIN_PHONE ? parsePalestinePhone(settings.ADMIN_PHONE) : undefined;
  if (settings.ADMIN_PHONE && !parsedAdmin) {
    throw new Error('ADMIN_PHONE — Expected a valid +970 or +972 Palestinian phone number');
  }
  const adminPhone = parsedAdmin?.e164;
  if (settings.PILOT_PAYMENTS && !settings.STAFF_WHATSAPP) {
    throw new Error('PILOT_PAYMENTS requires STAFF_WHATSAPP and INVITE_ONLY=true.');
  }
  if (Boolean(settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN) !== Boolean(settings.WHATSAPP_APP_SECRET)) {
    throw new Error('WHATSAPP_WEBHOOK_VERIFY_TOKEN and WHATSAPP_APP_SECRET must be set together.');
  }
  const vapidCount = [settings.VAPID_PUBLIC_KEY, settings.VAPID_PRIVATE_KEY, settings.VAPID_SUBJECT].filter(Boolean).length;
  if (vapidCount !== 0 && vapidCount !== 3) {
    throw new Error('VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT must be set together.');
  }
  if (
    vapidCount === 3 &&
    !validateVapidKeyPair(settings.VAPID_PUBLIC_KEY!, settings.VAPID_PRIVATE_KEY!)
  ) {
    throw new Error('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not a valid matching P-256 key pair.');
  }
  if (settings.NODE_ENV === 'production') checkProduction(settings, adminPhone);
  if (!settings.STAFF_WHATSAPP && !['127.0.0.1', '::1'].includes(settings.HOST)) {
    throw new Error('Development phone codes require a local HOST of 127.0.0.1 or ::1.');
  }
  if (settings.STAFF_WHATSAPP) {
    if (settings.INVITE_ONLY !== 'true' || settings.DEV_OTP_VISIBLE === 'true') {
      throw new Error('STAFF_WHATSAPP requires INVITE_ONLY=true and visible codes disabled.');
    }
  } else if (settings.DEV_OTP_VISIBLE === 'false' ||
      (settings.INVITE_ONLY === 'true' && settings.DEV_OTP_VISIBLE !== 'true')) {
    throw new Error('Local invitation tests require DEV_OTP_VISIBLE=true. Use test numbers only.');
  }
  return {
    googleClientId: settings.GOOGLE_CLIENT_ID,
    staffWhatsapp: settings.STAFF_WHATSAPP,
    pilotPayments: settings.PILOT_PAYMENTS ?? (settings.STAFF_WHATSAPP ? 'cash_and_bank' as const : undefined),
    adminPhone,
    whatsappWebhookVerifyToken: settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
    whatsappAppSecret: settings.WHATSAPP_APP_SECRET,
    whatsappAccessToken: settings.WHATSAPP_ACCESS_TOKEN,
    whatsappPhoneNumberId: settings.WHATSAPP_PHONE_NUMBER_ID,
    defaultParcelDeliveryFeeAgorot: settings.DEFAULT_PARCEL_DELIVERY_FEE_AGOROT,
    defaultBankTransferFeeAgorot: settings.DEFAULT_BANK_TRANSFER_FEE_AGOROT,
    inspectionDecisionHours: settings.INSPECTION_DECISION_HOURS,
    inspectionCompletionHours: settings.INSPECTION_COMPLETION_HOURS,
    acceptedOfferCheckoutHours: settings.ACCEPTED_OFFER_CHECKOUT_HOURS,
    returnWindowHours: settings.RETURN_WINDOW_HOURS,
    merchantReturnWindowHours: settings.MERCHANT_RETURN_WINDOW_HOURS,
    vapidPublicKey: settings.VAPID_PUBLIC_KEY,
    vapidPrivateKey: settings.VAPID_PRIVATE_KEY,
    vapidSubject: settings.VAPID_SUBJECT,
    maintenanceToken: settings.MAINTENANCE_TOKEN,
    inviteOnly: settings.INVITE_ONLY === 'true',
    hostname: settings.HOST, port: settings.PORT, dataDir: path.resolve(settings.DATA_DIR),
    trustProxy: settings.TRUST_PROXY === 'true', trustedOrigins: settings.TRUSTED_ORIGINS,
  };
}

function checkProduction(settings: z.infer<typeof environment>, adminPhone?: string) {
  const blockers: string[] = [];
  if (!settings.STAFF_WHATSAPP) {
    blockers.push('Development phone verification cannot run in production.');
    blockers.push('Simulated cash collection cannot process real payments.');
  } else {
    if (!settings.PILOT_PAYMENTS) {
      blockers.push('Set PILOT_PAYMENTS to cash_only, cash_and_bank, or rehearsal.');
    }
    if (!adminPhone) {
      blockers.push('Set ADMIN_PHONE to the operator phone number (+970 or +972).');
    }
    if (!['127.0.0.1', '::1'].includes(settings.HOST) && settings.TRUST_PROXY !== 'true') {
      blockers.push('Set TRUST_PROXY=true when running behind a reverse proxy.');
    }
  }
  if (settings.INVITE_ONLY !== 'true') blockers.push('Set INVITE_ONLY=true for the pilot.');
  if (settings.DEV_OTP_VISIBLE === 'true') blockers.push('Disable DEV_OTP_VISIBLE.');
  if (!path.isAbsolute(settings.DATA_DIR)) blockers.push('Set an absolute DATA_DIR.');
  if (!settings.TRUSTED_ORIGINS?.length || !settings.TRUSTED_ORIGINS.every(value => value.startsWith('https://'))) {
    blockers.push('Set TRUSTED_ORIGINS to HTTPS origins.');
  }
  if (settings.GOOGLE_CLIENT_ID && !settings.TRUSTED_ORIGINS?.some(value => {
    const { hostname } = new URL(value);
    return hostname.includes('.') && !isIP(hostname);
  })) {
    blockers.push('Google sign-in requires a domain in TRUSTED_ORIGINS.');
  }
  if (settings.PORT === 0) blockers.push('Set PORT to a fixed port.');
  if (settings.ALLOW_DEV_SEED === 'true') blockers.push('Disable ALLOW_DEV_SEED.');
  for (const file of ['dist/server/index.mjs', 'dist/web/index.html', 'dist/web/sw.js']) {
    if (!existsSync(file)) blockers.push('Missing build file ' + file);
  }
  if (blockers.length > 0) {
    throw new Error('Production launch blocked\n' + blockers.join('\n'));
  }
}
