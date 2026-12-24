const KEY = 'jenin:story-seen';

/** The opening story is for someone new, so each browser shows it by itself only once. */
export function hasSeenStory(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    // Some in-app browsers block storage. The story can still be skipped with one tap.
    return false;
  }
}

export function markStorySeen(): void {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    // Nothing to remember it in.
  }
}
