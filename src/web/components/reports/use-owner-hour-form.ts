import { useState, type FormEvent } from 'react';
import { formatHebronDateYmd, type OwnerHourCategory } from '@domain/reports/types';
import { normalizeDigits, parseShekelsToAgorot } from '@web/lib/formatters';

export interface OwnerHourPayload {
  workDate: string;
  category: OwnerHourCategory;
  durationMinutes: number;
  expenseAgorot: number;
  notesAr?: string;
}

/** Reads the minutes (1 to 1440, Arabic digits allowed) and the shekel expense (empty means 0). */
function parseOwnerHourNumbers(
  durationMinutes: string,
  expenseShekels: string,
): { ok: true; minutes: number; expenseAgorot: number } | { ok: false; error: string } {
  const cleanedDuration = normalizeDigits(durationMinutes).trim();
  const minutes = /^\d+$/.test(cleanedDuration) ? Number.parseInt(cleanedDuration, 10) : Number.NaN;
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
    return { ok: false, error: 'أدخل مدة صحيحة بالدقائق بين 1 و 1440.' };
  }
  const expenseTrimmed = expenseShekels.trim();
  const expenseAgorot = expenseTrimmed === '' ? 0 : parseShekelsToAgorot(expenseTrimmed);
  if (expenseAgorot === null || expenseAgorot < 0) {
    return { ok: false, error: 'أدخل قيمة مصاريف صحيحة بالشيكل (مثال: 12.75).' };
  }
  return { ok: true, minutes, expenseAgorot };
}

/** The owner-hours form: its fields, its own validation error and the submit handler. */
export function useOwnerHourForm(onCreateEntry: (payload: OwnerHourPayload) => Promise<unknown>) {
  const [workDate, setWorkDate] = useState(() => formatHebronDateYmd(new Date()));
  const [category, setCategory] = useState<OwnerHourCategory>('intake_inspection');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [expenseShekels, setExpenseShekels] = useState('0');
  const [notesAr, setNotesAr] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseOwnerHourNumbers(durationMinutes, expenseShekels);
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }
    setFormError(null);
    try {
      await onCreateEntry({
        workDate,
        category,
        durationMinutes: parsed.minutes,
        expenseAgorot: parsed.expenseAgorot,
        notesAr: notesAr.trim() || undefined,
      });
      setNotesAr('');
      setExpenseShekels('0');
    } catch {
      // Parent renders API error; keep form values intact for editing.
    }
  }

  return {
    workDate, setWorkDate, category, setCategory, durationMinutes, setDurationMinutes,
    expenseShekels, setExpenseShekels, notesAr, setNotesAr, formError, handleSubmit,
  };
}

export type OwnerHourForm = ReturnType<typeof useOwnerHourForm>;
