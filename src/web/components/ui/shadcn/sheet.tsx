import type { ComponentProps } from 'react';
import { X } from 'lucide-react';
import { Dialog as SheetPrimitive } from 'radix-ui';
import { cn } from '@web/lib/cn';

/*
 * Slide-in panel from the shadcn/ui registry, restyled with the DESIGN.md tokens.
 * Radix traps focus inside, closes on Escape and returns focus to the trigger.
 * "bottom" suits phones; "end" slides in from the inline end (the left in Arabic);
 * "adaptive" is "bottom" on phones and tablets and "end" on desktop.
 */

export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;

const SIDES = {
  bottom:
    'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-[28px] pb-[env(safe-area-inset-bottom)] data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom',
  end:
    'inset-y-0 end-0 h-full w-[min(26rem,100%)] data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left ltr:data-[state=open]:slide-in-from-right ltr:data-[state=closed]:slide-out-to-right',
  // From the bottom below 1024px, from the inline end from 1024px: position and slide direction switch together.
  adaptive:
    'max-lg:inset-x-0 max-lg:bottom-0 max-lg:max-h-[88dvh] max-lg:rounded-t-[28px] max-lg:pb-[env(safe-area-inset-bottom)] max-lg:data-[state=open]:slide-in-from-bottom max-lg:data-[state=closed]:slide-out-to-bottom lg:inset-y-0 lg:end-0 lg:h-full lg:w-[26rem] lg:data-[state=open]:slide-in-from-left lg:data-[state=closed]:slide-out-to-left',
} as const;

export function SheetContent({
  className,
  children,
  side = 'bottom',
  closeLabel = 'إغلاق',
  onCloseAutoFocus,
  ...props
}: ComponentProps<typeof SheetPrimitive.Content> & { side?: keyof typeof SIDES; closeLabel?: string }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className="fixed inset-0 z-50 bg-ink/30 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:pointer-events-none"
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        // Focus the panel itself on open (screen readers announce its title) instead of
        // the first field, so the keyboard does not pop up and no field looks pre-selected.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          const active = document.activeElement;
          const panel = event.currentTarget as HTMLElement | null;
          if (active && active !== document.body && panel && !panel.contains(active)) {
            event.preventDefault();
          }
        }}
        className={cn(
          'fixed z-50 flex flex-col bg-surface text-ink shadow-raised outline-none duration-300 ease-out-strong data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=closed]:pointer-events-none',
          SIDES[side],
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close
          aria-label={closeLabel}
          className="absolute end-3 top-3 flex size-11 items-center justify-center rounded-full text-ink-muted transition-colors duration-150 hover:bg-sunken hover:text-ink"
        >
          <X className="size-5" aria-hidden="true" />
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

export function SheetHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sheet-header" className={cn('flex min-h-16 items-center px-5 pe-16 pt-2', className)} {...props} />;
}

export function SheetFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sheet-footer" className={cn('mt-auto flex gap-2 border-t p-4', className)} {...props} />;
}

export function SheetTitle({ className, ...props }: ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn('m-0 text-heading font-bold text-ink', className)} {...props} />;
}

export const SheetDescription = SheetPrimitive.Description;
