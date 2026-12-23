import type { ActionFeedback } from '@web/lib/use-action-feedback';

/** What every case action needs: the open case, how to report the result, and how to reload the lists. */
export interface DisputeActionContext {
  disputeId: string | null;
  feedback: ActionFeedback;
  refresh: () => void;
}
