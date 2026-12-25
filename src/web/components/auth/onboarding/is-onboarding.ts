type UnfinishedAccount = { isAdultConfirmed: boolean; needsPassword?: boolean };

/** A new member still has to fill in a profile, and a new admin still has to choose a password. */
export function isAccountUnfinished(user: UnfinishedAccount): boolean {
  return !user.isAdultConfirmed || Boolean(user.needsPassword);
}

/** True while /auth shows onboarding instead of the account, so the app shell steps aside. */
export function isOnboardingView(user: UnfinishedAccount | null | undefined, state: unknown): boolean {
  return !user || isAccountUnfinished(user) || Boolean((state as { welcome?: boolean } | null)?.welcome);
}
