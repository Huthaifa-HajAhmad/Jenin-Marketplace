import path from 'node:path';
import { serve } from '@hono/node-server';
import { LocalDiskImageStorage } from './adapters/image-storage';
import { DevPhoneVerificationAdapter } from './adapters/phone-verification';
import { openDatabase } from './db/connection';
import { createApp } from './http/app';

const hostname = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3001);
const dataDir = path.resolve(process.env.DATA_DIR ?? 'data');
const dbPath = path.join(dataDir, 'jenin.db');
const uploadsDir = path.join(dataDir, 'uploads');
const webDistDir = path.resolve('dist/web');

const { sqlite, db } = openDatabase(dbPath);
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
  config: {
    trustProxy: process.env.TRUST_PROXY === 'true',
    trustedOrigins: process.env.TRUSTED_ORIGINS
      ? process.env.TRUSTED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
      : undefined,
  },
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
