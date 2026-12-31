import crypto from 'node:crypto';
import { isIP } from 'node:net';

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface PushDeliveryResult {
  ok: boolean;
  status?: number;
  gone?: boolean;
}

export interface PushDeliveryProvider {
  send(sub: PushSubscriptionRecord, payload: PushPayload): Promise<PushDeliveryResult>;
}

function padLeft(buf: Buffer, length: number): Buffer {
  return buf.length >= length ? buf : Buffer.concat([Buffer.alloc(length - buf.length), buf]);
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

function fromBase64Url(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

function hkdf(ikm: Buffer, salt: Buffer, info: Buffer, length: number): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));
}

export function isAllowedPushEndpoint(raw: string): boolean {
  const parsed = URL.parse(raw);
  if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port !== '') {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || isIP(host) !== 0) {
    return false;
  }
  return (
    host === 'fcm.googleapis.com' ||
    host.endsWith('.fcm.googleapis.com') ||
    host === 'android.googleapis.com' ||
    /^jmt\d+\.google\.com$/.test(host) ||
    host === 'push.services.mozilla.com' ||
    host.endsWith('.push.services.mozilla.com') ||
    host.endsWith('.push.mozaws.net') ||
    host === 'notify.windows.com' ||
    host.endsWith('.notify.windows.com') ||
    host.endsWith('.wns.windows.com') ||
    host === 'push.apple.com' ||
    host.endsWith('.push.apple.com') ||
    host.endsWith('.push.brave.com') ||
    host.endsWith('.push.opera.com') ||
    host.endsWith('.push.samsungosp.com')
  );
}

/**
 * Verifies that the supplied base64url VAPID public and private keys form a matching P-256 pair.
 */
export function validateVapidKeyPair(publicKeyBase64Url: string, privateKeyBase64Url: string): boolean {
  try {
    const pub = fromBase64Url(publicKeyBase64Url);
    const priv = fromBase64Url(privateKeyBase64Url);
    if (pub.length !== 65 || pub[0] !== 0x04 || priv.length !== 32) return false;
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(priv);
    const derived = ecdh.getPublicKey(null, 'uncompressed');
    return derived.length === pub.length && crypto.timingSafeEqual(pub, derived);
  } catch {
    return false;
  }
}

/**
 * Generates uncompressed P-256 VAPID keypair encoded as base64url (RFC 8292).
 */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    publicKey: toBase64Url(ecdh.getPublicKey(null, 'uncompressed')),
    privateKey: toBase64Url(padLeft(ecdh.getPrivateKey(), 32)),
  };
}

function createVapidPrivateKeyObject(publicKeyBase64Url: string, privateKeyBase64Url: string): crypto.KeyObject {
  const pub = fromBase64Url(publicKeyBase64Url);
  const priv = fromBase64Url(privateKeyBase64Url);
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error('Invalid VAPID public key (expected uncompressed 65-byte P-256 key).');
  }
  if (priv.length !== 32) {
    throw new Error('Invalid VAPID private key (expected 32-byte P-256 scalar).');
  }
  return crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: toBase64Url(pub.subarray(1, 33)),
      y: toBase64Url(pub.subarray(33, 65)),
      d: toBase64Url(priv),
    },
    format: 'jwk',
  });
}

/**
 * Builds an RFC 8292 Authorization header (`vapid t=<jwt>, k=<publicKey>`).
 */
export function buildVapidAuthHeader(
  endpoint: string,
  subject: string,
  publicKey: string,
  privateKey: string,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const aud = new URL(endpoint).origin;
  const headerB64 = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' }), 'utf8'));
  const claimsB64 = toBase64Url(
    Buffer.from(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: subject }), 'utf8'),
  );
  const signingInput = `${headerB64}.${claimsB64}`;
  const key = createVapidPrivateKeyObject(publicKey, privateKey);
  const signature = crypto.sign('sha256', Buffer.from(signingInput, 'ascii'), {
    key,
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${signingInput}.${toBase64Url(signature)}, k=${publicKey}`;
}

/**
 * Encrypts a push message using RFC 8291 (`aes128gcm` content encoding).
 */
export function encryptWebPushPayload(
  plaintext: Buffer,
  uaPublicKeyBase64Url: string,
  authSecretBase64Url: string,
  saltOverride?: Buffer,
  ephemeralPrivateKeyOverride?: Buffer,
): Buffer {
  const uaPub = fromBase64Url(uaPublicKeyBase64Url);
  const authSecret = fromBase64Url(authSecretBase64Url);
  if (uaPub.length !== 65 || uaPub[0] !== 0x04) {
    throw new Error('Invalid subscription p256dh key.');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid subscription auth secret.');
  }

  const serverEcdh = crypto.createECDH('prime256v1');
  if (ephemeralPrivateKeyOverride) {
    serverEcdh.setPrivateKey(ephemeralPrivateKeyOverride);
  } else {
    serverEcdh.generateKeys();
  }
  const asPub = serverEcdh.getPublicKey(null, 'uncompressed');
  const sharedSecret = serverEcdh.computeSecret(uaPub);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'ascii'), uaPub, asPub]);
  const ikm = hkdf(sharedSecret, authSecret, keyInfo, 32);

  const salt = saltOverride ?? crypto.randomBytes(16);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'ascii'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'ascii'), 12);

  const record = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(record), cipher.final()]);
  const tag = cipher.getAuthTag();

  const header = Buffer.alloc(16 + 4 + 1 + asPub.length);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = asPub.length;
  asPub.copy(header, 21);

  return Buffer.concat([header, ciphertext, tag]);
}

export class VapidWebPushAdapter implements PushDeliveryProvider {
  constructor(
    private readonly config: { publicKey: string; privateKey: string; subject: string },
  ) {}

  async send(sub: PushSubscriptionRecord, payload: PushPayload): Promise<PushDeliveryResult> {
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      return { ok: false, gone: true };
    }
    let body: Buffer;
    let authHeader: string;
    try {
      body = encryptWebPushPayload(
        Buffer.from(JSON.stringify(payload), 'utf8'),
        sub.p256dh,
        sub.auth,
      );
      authHeader = buildVapidAuthHeader(
        sub.endpoint,
        this.config.subject,
        this.config.publicKey,
        this.config.privateKey,
      );
    } catch {
      return { ok: false, gone: true };
    }
    try {
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          Authorization: authHeader,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
        },
        body: new Uint8Array(body),
        signal: AbortSignal.timeout(8_000),
      });
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 404 || res.status === 410) {
        return { ok: false, status: res.status, gone: true };
      }
      if (!res.ok) {
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
          console.warn('[web-push] delivery rejected with status:', res.status);
        }
        return { ok: false, status: res.status };
      }
      return { ok: true, status: res.status };
    } catch {
      return { ok: false };
    }
  }
}
