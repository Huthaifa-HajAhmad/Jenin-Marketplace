import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { sha256Hex } from '../../services/phone-requests';
import { confirmSender, isAdminPhone } from '../../services/staff-confirmation';
import type { AppDependencies } from '../context';

const REFERENCE_RE = /otp_[A-Za-z0-9_-]+/;

interface WhatsappMessage {
  from?: string;
  is_echo?: boolean;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
}

interface WhatsappWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        messages?: WhatsappMessage[];
      };
    }>;
  }>;
}

function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

async function sendConfirmationReply(
  phoneNumberId: string,
  accessToken: string,
  to: string,
): Promise<void> {
  try {
    const res = await fetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: to.replace(/^\+/, ''),
        type: 'text',
        text: {
          body: '✅ تم تأكيد رقمك في سوق جنين للملابس. ارجع إلى المتصفح، سيتم دخولك تلقائياً.',
        },
      }),
    });
    if (!res.ok) {
      console.warn('[whatsapp-webhook] confirmation reply status:', res.status);
    }
  } catch (err) {
    console.warn('[whatsapp-webhook] confirmation reply failed:', err instanceof Error ? err.name : 'error');
  }
}

export function registerWhatsappWebhookRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/webhooks/whatsapp', (c) => {
    const verifyToken = deps.config?.whatsappWebhookVerifyToken;
    if (!verifyToken) return c.json({ error: 'غير متاح.' }, 404);

    const mode = c.req.query('hub.mode');
    const supplied = c.req.query('hub.verify_token') ?? '';
    const challenge = c.req.query('hub.challenge') ?? '';

    if (mode !== 'subscribe' || !supplied || !hashesEqual(sha256Hex(supplied), sha256Hex(verifyToken))) {
      return c.json({ error: 'رمز التحقق غير صحيح.' }, 403);
    }
    return c.text(challenge, 200);
  });

  app.post('/api/webhooks/whatsapp', async (c) => {
    const appSecret = deps.config?.whatsappAppSecret;
    if (!appSecret) return c.json({ error: 'غير متاح.' }, 404);

    const rawBody = await c.req.text();
    const signature = c.req.header('x-hub-signature-256') ?? '';
    if (!signature.startsWith('sha256=')) {
      return c.json({ error: 'التوقيع غير صالح.' }, 401);
    }
    const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')}`;
    if (!hashesEqual(signature, expected)) {
      return c.json({ error: 'التوقيع غير صالح.' }, 401);
    }

    let payload: WhatsappWebhookPayload;
    try {
      payload = JSON.parse(rawBody) as WhatsappWebhookPayload;
    } catch {
      return c.json({ error: 'بيانات غير صالحة.' }, 400);
    }

    const now = (deps.now ?? (() => new Date()))();
    let confirmedCount = 0;

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        // Ignore Meta WhatsApp Coexistence echoes of messages sent from the mobile Business App.
        if (change.field === 'smb_message_echoes') continue;
        for (const msg of change.value?.messages ?? []) {
          if (msg.is_echo) continue;
          const from = msg.from?.replace(/^\+/, '').trim();
          const text = msg.text?.body ?? msg.button?.text ?? '';
          const match = REFERENCE_RE.exec(text);
          if (!from || !match) continue;
          // Another admin confirms this one in the dashboard.
          if (isAdminPhone(deps.sqlite, `+${from}`)) continue;

          const confirmed = confirmSender(
            deps.sqlite,
            match[0],
            `+${from}`,
            now,
            { actor: 'whatsapp-webhook', note: 'توثيق تلقائي عبر واتساب' },
          );
          if (confirmed) {
            confirmedCount += 1;
            const phoneNumberId = deps.config?.whatsappPhoneNumberId;
            const accessToken = deps.config?.whatsappAccessToken;
            if (phoneNumberId && accessToken) {
              void sendConfirmationReply(phoneNumberId, accessToken, from);
            }
          }
        }
      }
    }

    return c.json({ ok: true, confirmedCount });
  });
}
