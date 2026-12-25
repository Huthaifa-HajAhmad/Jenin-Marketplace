export const PHONE_REQUEST_CODE_LENGTH = 5;

/**
 * The short number that ties a sign-in request to the visitor who started it. Only that visitor's
 * screen shows it, so staff learn it from the visitor. Digits only, because it may be read aloud.
 */
export function phoneRequestCode(reference: string): string {
  const value = Number.parseInt(reference.slice(-8), 16);
  return String(value % 10 ** PHONE_REQUEST_CODE_LENGTH).padStart(PHONE_REQUEST_CODE_LENGTH, '0');
}
