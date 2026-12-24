/** True on the address the first admin uses to set up the app: /auth#setup. */
export function hasSetupHash(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).has('setup');
}
