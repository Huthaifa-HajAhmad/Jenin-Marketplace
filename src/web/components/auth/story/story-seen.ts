import { safeStorageGet, safeStorageSet } from '@web/lib/http';

const KEY = 'jenin:story-seen';

/** The opening story is for someone new, so each browser shows it by itself only once. */
export const hasSeenStory = () => safeStorageGet(KEY) === '1';

export const markStorySeen = () => safeStorageSet(KEY, '1');
