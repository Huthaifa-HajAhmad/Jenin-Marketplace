/** True while /auth shows onboarding instead of the account, so the app shell steps aside. */
export function isOnboardingView(user: { isAdultConfirmed: boolean } | null | undefined, state: unknown): boolean {
  return !user || !user.isAdultConfirmed || Boolean((state as { welcome?: boolean } | null)?.welcome);
}
