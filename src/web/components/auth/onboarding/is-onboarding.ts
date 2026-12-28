type UnfinishedAccount = { isAdultConfirmed: boolean; needsPassword?: boolean };

/** A new member still has to fill in a profile, and a new admin still has to choose a password. */
export function isAccountUnfinished(user: UnfinishedAccount): boolean {
  return !user.isAdultConfirmed || Boolean(user.needsPassword);
}

let welcomePending = false;

/** Marks that a user just finished onboarding so WelcomeStep renders before location state commits. */
export function markWelcomePending() {
  welcomePending = true;
}

/** Clears the one-shot onboarding welcome flag once location state or leaving WelcomeStep handles it. */
export function clearWelcomePending() {
  welcomePending = false;
}

/** True while /auth shows onboarding instead of the account, so the app shell steps aside. */
export function isOnboardingView(user: UnfinishedAccount | null | undefined, state: unknown): boolean {
  if (!user) {
    welcomePending = false;
    return true;
  }
  return isAccountUnfinished(user) || welcomePending || Boolean((state as { welcome?: boolean } | null)?.welcome);
}
