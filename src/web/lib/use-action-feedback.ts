import { useState } from 'react';

/** The success or error line a page shows after an action. */
export interface ActionFeedback {
  notice: string | null;
  errorMsg: string | null;
  succeed: (message: string) => void;
  fail: (message: string) => void;
  clear: () => void;
  clearError: () => void;
}

/** Keeps at most one message: a new success hides the old error, and the other way round. */
export function useActionFeedback(): ActionFeedback {
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  return {
    notice,
    errorMsg,
    succeed: (message) => {
      setErrorMsg(null);
      setNotice(message);
    },
    fail: (message) => {
      setNotice(null);
      setErrorMsg(message);
    },
    clear: () => {
      setNotice(null);
      setErrorMsg(null);
    },
    clearError: () => setErrorMsg(null),
  };
}
