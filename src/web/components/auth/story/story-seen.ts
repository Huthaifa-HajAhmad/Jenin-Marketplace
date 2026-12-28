import { safeStorageGet, safeStorageSet } from '@web/lib/http';

const KEY = 'jenin:story-seen';

/** Returning visitors can go straight to sign-in. */
export const hasSeenStory = () => safeStorageGet(KEY) === '1';

export const markStorySeen = () => safeStorageSet(KEY, '1');
