import type { MiddlewareHandler } from 'hono';
import { resolveCookieSecure, type AppDependencies } from './context';

function contentSecurityPolicy(google: boolean) {
  const gsi = google ? ' https://accounts.google.com/gsi/' : '';
  return [
    "default-src 'self'",
    `script-src 'self'${google ? gsi + 'client' : ''}`,
    `style-src 'self' 'unsafe-inline'${google ? gsi + 'style' : ''}`,
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${gsi}`,
    `frame-src 'self'${google ? ' https://accounts.google.com/' : ''}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ');
}

export function createSecurityHeadersMiddleware(deps: AppDependencies): MiddlewareHandler {
  const policy = contentSecurityPolicy(Boolean(deps.config?.googleClientId));
  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header('Content-Security-Policy', policy);
    if (resolveCookieSecure(c, deps)) {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  };
}
