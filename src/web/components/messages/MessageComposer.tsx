import { useState, type FormEvent } from 'react';
import { STRUCTURED_PROMPTS_AR } from '@domain/messaging/contact-filter';
import { Button, Input } from '@web/components/ui';

export interface MessagePayload {
  kind: 'structured' | 'text';
  bodyAr: string;
}

function StructuredPrompts({ isPending, onSend }: { isPending: boolean; onSend: (payload: MessagePayload) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {STRUCTURED_PROMPTS_AR.map((prompt) => (
        <Button key={prompt} variant="secondary" size="sm" disabled={isPending} onClick={() => onSend({ kind: 'structured', bodyAr: prompt })}>
          {prompt}
        </Button>
      ))}
    </div>
  );
}

/**
 * Ready-made questions plus a free-text box. The server rejects phone numbers
 * and links, and its error is shown by the parent.
 */
export function MessageComposer({
  onSend,
  isPending,
  inputLabel,
  placeholder,
  showPrompts = true,
}: {
  onSend: (payload: MessagePayload, options: { onSuccess: () => void }) => void;
  isPending: boolean;
  inputLabel: string;
  placeholder: string;
  showPrompts?: boolean;
}) {
  const [text, setText] = useState('');
  const canSend = !isPending && text.trim().length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSend) onSend({ kind: 'text', bodyAr: text.trim() }, { onSuccess: () => setText('') });
  };

  return (
    <div className="space-y-3">
      {showPrompts && (
        <StructuredPrompts isPending={isPending} onSend={(payload) => onSend(payload, { onSuccess: () => undefined })} />
      )}
      <form onSubmit={submit} className="flex gap-2">
        <Input
          aria-label={inputLabel}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1"
        />
        <Button type="submit" disabled={!canSend}>
          إرسال
        </Button>
      </form>
    </div>
  );
}
