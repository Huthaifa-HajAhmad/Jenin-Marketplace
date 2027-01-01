import { isAllowedCategory } from '@domain/listings/rules';
import type { ListingDraft } from '@web/components/listings/create/listing-draft';
import type { UploadedPhoto } from '@web/components/listings/create/use-photo-uploads';

const KEY = 'jenin:listing-draft';
/** The server deletes photos that no listing uses after 24 hours, so older ones are not brought back. */
const PHOTO_LIFETIME_MS = 20 * 60 * 60 * 1000;

interface SavedDraft {
  userId: string;
  photosSince: number;
  draft: ListingDraft;
  photos: UploadedPhoto[];
  /** The page visit that saved it, so a donation link sets the purpose once and not on every reload. */
  visit: string;
}

function readSaved(userId: string): SavedDraft | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as SavedDraft | null;
    return saved?.userId === userId ? saved : null;
  } catch {
    // Some in-app browsers block storage; the form then starts empty.
    return null;
  }
}

/** The unfinished listing this member left in this tab, or null. */
export function readListingDraft(userId: string, nowMs = Date.now()) {
  const saved = readSaved(userId);
  if (!saved) return null;
  if (!isAllowedCategory(saved.draft.category)) {
    saved.draft.category = '';
    saved.draft.measurements = {};
  }
  return { draft: saved.draft, visit: saved.visit, photos: nowMs - saved.photosSince < PHOTO_LIFETIME_MS ? saved.photos : [] };
}

/** Saves the form in this tab only. Closing the tab, signing out or publishing removes it. */
export function saveListingDraft(userId: string, form: Pick<SavedDraft, 'draft' | 'photos' | 'visit'>, nowMs = Date.now()) {
  const previous = readSaved(userId);
  // The age counts from the first photo still in the form, because that one is deleted first.
  const keepsOldPhoto = previous?.photos.some((old) => form.photos.some((photo) => photo.photoId === old.photoId));
  const photosSince = previous && keepsOldPhoto ? previous.photosSince : nowMs;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ userId, photosSince, ...form } satisfies SavedDraft));
  } catch {
    // Blocked storage only means the draft is not kept.
  }
}

export function clearListingDraft() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
