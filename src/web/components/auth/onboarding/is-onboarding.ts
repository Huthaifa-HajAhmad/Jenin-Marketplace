type UnfinishedAccount = { isAdultConfirmed: boolean; needsPassword?: boolean };

/** A new member still has to fill in a profile, and a new admin still has to choose a password. */
export function isAccountUnfinished(user: UnfinishedAccount): boolean {
  return !user.isAdultConfirmed || Boolean(user.needsPassword);
}

let welcomePendingUserId: string | null = null;

/** Marks the completing user's ID so WelcomeStep renders before location state commits. */
export function markWelcomePending(userId: string) {
  welcomePendingUserId = userId;
}

/** Clears the one-shot onboarding welcome flag once location state, sign-out, or navigation handles it. */
export function clearWelcomePending() {
  welcomePendingUserId = null;
}

/** True while /auth shows onboarding instead of the account, so the app shell steps aside. */
export function isOnboardingView(user: (UnfinishedAccount & { id?: string }) | null | undefined, state: unknown): boolean {
  if (!user) return true;
  const matchesPending = Boolean(user.id && welcomePendingUserId === user.id);
  return isAccountUnfinished(user) || matchesPending || Boolean((state as { welcome?: boolean } | null)?.welcome);
}
