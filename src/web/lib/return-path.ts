const KEY = 'jenin:return-path';

/** A sign-in link for a page that needs an account: signing in leads back to it instead of the account page. */
export const SIGN_IN_AND_RETURN = '/auth?return';

/**
 * Only same-site pages outside sign-in count. "//host" and "/\host" are rejected because
 * browsers and the router treat them as other websites.
 */
function isSafePath(path: string | null): path is string {
  return Boolean(path?.startsWith('/') && !/^\/[/\\]/.test(path) && !path.startsWith('/auth'));
}

/** Remembers the last page outside sign-in, so onboarding can send the visitor back there. */
export function rememberReturnPath(path: string) {
  if (!isSafePath(path)) return;
  try {
    window.sessionStorage.setItem(KEY, path);
  } catch {
    // Some in-app browsers block storage; onboarding then returns to the home page.
  }
}

export function readReturnPath(): string {
  try {
    const path = window.sessionStorage.getItem(KEY);
    return isSafePath(path) ? path : '/';
  } catch {
    return '/';
  }
}
