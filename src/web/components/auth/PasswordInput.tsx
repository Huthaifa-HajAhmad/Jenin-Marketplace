import { useState, type ComponentProps } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input } from '@web/components/ui';
import { cn } from '@web/lib/cn';

/** A password field with a button that shows what was typed. */
export function PasswordInput({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const [isVisible, setIsVisible] = useState(false);
  const Icon = isVisible ? EyeOff : Eye;
  return (
    <div className="relative">
      <Input {...props} type={isVisible ? 'text' : 'password'} dir="ltr" autoCapitalize="none" spellCheck={false} className={cn('h-12 pr-12', className)} />
      <button
        type="button"
        aria-label={isVisible ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
        onClick={() => setIsVisible(!isVisible)}
        className="absolute inset-y-0 right-0.5 my-auto grid size-11 place-items-center rounded-control text-ink-muted hover:text-ink"
      >
        <Icon className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
