import { purgeExpiredAuth } from './services/auth-service';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { LocalDiskImageStorage } from './adapters/image-storage';
import { DevPhoneVerificationAdapter } from './adapters/phone-verification';
import { openDatabase } from './db/connection';
import { createApp } from './http/app';
import { serverSettings } from './settings';

const { hostname, port, dataDir, trustProxy, trustedOrigins } = serverSettings(
  process.argv.includes('--check-production') ? { ...process.env, NODE_ENV: 'production' } : process.env,
);
const dbPath = path.join(dataDir, 'jenin.db');
const uploadsDir = path.join(dataDir, 'uploads');
const webDistDir = path.resolve('dist/web');

const { sqlite, db } = openDatabase(dbPath);
purgeExpiredAuth(sqlite, new Date());
setInterval(() => purgeExpiredAuth(sqlite, new Date()), 60 * 60 * 1000).unref();
const otpProvider = new DevPhoneVerificationAdapter({
  isProduction: process.env.NODE_ENV === 'production',
});
const imageStorage = new LocalDiskImageStorage(uploadsDir);

const app = createApp({
  db,
  sqlite,
  otpProvider,
  imageStorage,
  webDistDir,
  config: { trustProxy, trustedOrigins },
});

serve(
  {
    fetch: app.fetch,
    hostname,
    port,
  },
  (info) => {
    console.log(`Jenin Marketplace API listening on http://${hostname}:${info.port}`);
  },
);
