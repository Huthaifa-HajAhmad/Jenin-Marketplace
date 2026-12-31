import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  VapidWebPushAdapter,
  buildVapidAuthHeader,
  encryptWebPushPayload,
  generateVapidKeys,
  isAllowedPushEndpoint,
  validateVapidKeyPair,
} from '../../src/server/adapters/web-push';

afterEach(() => {
  vi.unstubAllGlobals();
});

function hkdf(ikm: Buffer, salt: Buffer, info: Buffer, length: number): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));
}

describe('RFC 8291 & RFC 8292 Web Push helpers', () => {
  it('generates valid P-256 VAPID keys and signs verifiable ES256 JWT headers', () => {
    const keys = generateVapidKeys();
    const pub = Buffer.from(keys.publicKey, 'base64url');
    const priv = Buffer.from(keys.privateKey, 'base64url');
    expect(pub.length).toBe(65);
    expect(pub[0]).toBe(0x04);
    expect(priv.length).toBe(32);

    const nowSec = 1_760_000_000;
    const header = buildVapidAuthHeader(
      'https://fcm.googleapis.com/fcm/send/example',
      'mailto:admin@example.com',
      keys.publicKey,
      keys.privateKey,
      nowSec,
    );
    expect(header.startsWith('vapid t=')).toBe(true);
    expect(header.endsWith(`, k=${keys.publicKey}`)).toBe(true);

    const token = header.slice('vapid t='.length, header.indexOf(', k='));
    const [hB64, cB64, sB64] = token.split('.');
    const claims = JSON.parse(Buffer.from(cB64!, 'base64url').toString('utf8')) as {
      aud: string;
      exp: number;
      sub: string;
    };
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.exp).toBe(nowSec + 12 * 3600);
    expect(claims.sub).toBe('mailto:admin@example.com');

    const verifyKey = crypto.createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: pub.subarray(1, 33).toString('base64url'),
        y: pub.subarray(33, 65).toString('base64url'),
      },
      format: 'jwk',
    });
    const ok = crypto.verify(
      'sha256',
      Buffer.from(`${hB64}.${cB64}`, 'ascii'),
      { key: verifyKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(sB64!, 'base64url'),
    );
    expect(ok).toBe(true);
  });

  it('encrypts Arabic JSON payload with aes128gcm that decrypts cleanly on the user agent', () => {
    const uaEcdh = crypto.createECDH('prime256v1');
    uaEcdh.generateKeys();
    const uaPub = uaEcdh.getPublicKey(null, 'uncompressed');
    const authSecret = crypto.randomBytes(16);

    const plaintext = Buffer.from(
      JSON.stringify({ title: 'سوق جنين للملابس', body: 'لديك رسالة جديدة', url: '/notifications' }),
      'utf8',
    );
    const body = encryptWebPushPayload(
      plaintext,
      uaPub.toString('base64url'),
      authSecret.toString('base64url'),
    );

    // Parse RFC 8291 header: salt(16) || rs(4) || idlen(1) || asPub(65)
    const salt = body.subarray(0, 16);
    const rs = body.readUInt32BE(16);
    const idlen = body[20]!;
    expect(rs).toBe(4096);
    expect(idlen).toBe(65);
    const asPub = body.subarray(21, 21 + idlen);
    const encrypted = body.subarray(21 + idlen);
    const ciphertext = encrypted.subarray(0, encrypted.length - 16);
    const tag = encrypted.subarray(encrypted.length - 16);

    const sharedSecret = uaEcdh.computeSecret(asPub);
    const ikm = hkdf(
      sharedSecret,
      authSecret,
      Buffer.concat([Buffer.from('WebPush: info\0', 'ascii'), uaPub, asPub]),
      32,
    );
    const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'ascii'), 16);
    const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'ascii'), 12);

    const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    expect(decrypted[decrypted.length - 1]).toBe(0x02);
    expect(decrypted.subarray(0, decrypted.length - 1).toString('utf8')).toBe(plaintext.toString('utf8'));
  });

  it('matches the official RFC 8291 Appendix A test vector byte-for-byte', () => {
    const uaPublic = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
    const asPrivate = Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url');
    const authSecret = 'BTBZMqHH6r4Tts7J_aSIgg';
    const salt = Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url');
    const plaintext = Buffer.from('When I grow up, I want to be a watermelon', 'utf8');

    const body = encryptWebPushPayload(plaintext, uaPublic, authSecret, salt, asPrivate);
    const header = body.subarray(0, 86);
    expect(header.subarray(0, 16).toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlw');
    expect(header.readUInt32BE(16)).toBe(4096);
    expect(header[20]).toBe(65);
    expect(header.subarray(21).toString('base64url')).toBe(
      'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    );
    expect(body.subarray(86).toString('base64url')).toBe(
      '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
    );
  });

  it('validates VAPID key pairs and allowlists push endpoints against SSRF', async () => {
    const pairA = generateVapidKeys();
    const pairB = generateVapidKeys();
    expect(validateVapidKeyPair(pairA.publicKey, pairA.privateKey)).toBe(true);
    expect(validateVapidKeyPair(pairA.publicKey, pairB.privateKey)).toBe(false);
    expect(validateVapidKeyPair('bad', 'bad')).toBe(false);

    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://sub.fcm.googleapis.com/wp/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://android.googleapis.com/gcm/send/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://jmt17.google.com/encryption/v1/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://push.services.mozilla.com/wpush/v2/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://updates.push.mozaws.net/wpush/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://notify.windows.com/w/?token=abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://wns2-bl2p.notify.windows.com/w/?token=abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://wns.wns.windows.com/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://push.apple.com/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://p1.push.brave.com/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://p1.push.opera.com/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://p1.push.samsungosp.com/abc')).toBe(true);

    for (const bad of [
      'https://attacker.example/x',
      'https://storage.googleapis.com/bucket/x',
      'https://script.google.com/macros/x',
      'https://jmt.google.com/x',
      'https://permanently-removed.invalid/abc',
      'https://localhost/x',
      'https://127.0.0.1/x',
      'https://[::1]/x',
      'https://fcm.googleapis.com:8443/fcm/send/abc',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://user:pass@fcm.googleapis.com/fcm/send/abc',
    ]) {
      expect(isAllowedPushEndpoint(bad), bad).toBe(false);
    }

    const ua = crypto.createECDH('prime256v1');
    ua.generateKeys();
    const p256dh = ua.getPublicKey(null, 'uncompressed').toString('base64url');
    const auth = crypto.randomBytes(16).toString('base64url');
    const adapter = new VapidWebPushAdapter({ ...pairA, subject: 'mailto:ops@example.com' });

    const fetchMock = vi.fn(async () => new Response('rate limited', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);

    // Disallowed endpoint never triggers fetch and is marked gone for cleanup.
    const blocked = await adapter.send(
      { id: 's1', endpoint: 'https://attacker.example/hook', p256dh, auth },
      { title: 't', body: 'b', url: '/', tag: 'x' },
    );
    expect(blocked).toEqual({ ok: false, gone: true });
    expect(fetchMock).not.toHaveBeenCalled();

    // Allowed endpoint uses redirect: 'manual' and does not prune on 429.
    const throttled = await adapter.send(
      { id: 's2', endpoint: 'https://fcm.googleapis.com/fcm/send/token', p256dh, auth },
      { title: 't', body: 'b', url: '/', tag: 'x' },
    );
    expect(throttled).toEqual({ ok: false, status: 429 });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://fcm.googleapis.com/fcm/send/token',
      expect.objectContaining({ redirect: 'manual', method: 'POST' }),
    );
  });
});
