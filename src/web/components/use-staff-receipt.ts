import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { parseShekelsToAgorot } from '@web/lib/formatters';
import { invalidateAfterAdminMutation, invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';

export type ReceiptChannel = 'cash' | 'bank';
export type Custodian = 'shop' | 'courier';

export interface StaffReceiptOptions {
  amount: number;
  method?: ReceiptChannel;
  cashOnly?: boolean;
  chooseCustodian?: boolean;
  defaultCustodian: Custodian;
  record: (receipt: string, custodian: Custodian) => Promise<unknown>;
}

/**
 * State for recording a cash or bank receipt. In cash-only pilots (or when the
 * method is fixed) the channel cannot change. A bank payment always lands with the
 * shop. Changing any field clears the confirmation tick, so staff confirm what they see.
 */
export function useStaffReceipt({ amount, method, cashOnly, chooseCustodian, defaultCustodian, record }: StaffReceiptOptions) {
  const client = useQueryClient();
  const me = client.getQueryData<{ pilotPayments?: string }>(queryKeys.me());
  const isCashOnly = cashOnly ?? me?.pilotPayments === 'cash_only';
  const [channel, setChannel] = useState<ReceiptChannel>(isCashOnly ? 'cash' : (method ?? 'cash'));
  const effectiveChannel: ReceiptChannel = isCashOnly ? 'cash' : (method ?? channel);
  const [reference, setReference] = useState('');
  // Fixed for the life of the form, so pressing the button twice sends the same payment, not a second one.
  const [ownNumber] = useState(() => crypto.randomUUID().slice(0, 8).toUpperCase());
  const [value, setValue] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [holder, setHolder] = useState<Custodian>(defaultCustodian);
  const save = useMutation({
    mutationFn: (ref: string) => record(ref, effectiveChannel === 'bank' ? 'shop' : holder),
    onSettled: () => Promise.all([invalidateAfterAdminMutation(client), invalidateAfterOrderMutation(client)]),
  });
  const amountMismatch = value.trim() !== '' && parseShekelsToAgorot(value) !== amount;
  // Cash often has no paper receipt, so the number may stay empty. A bank payment always has one.
  const needsReference = effectiveChannel === 'bank';
  const ready = confirmed && (!needsReference || reference.trim() !== '') && parseShekelsToAgorot(value) === amount;

  const changeChannel = (next: ReceiptChannel) => {
    setChannel(next);
    if (chooseCustodian && next === 'bank') setHolder('shop');
    setConfirmed(false);
  };
  const unconfirmAfter = <T,>(set: (next: T) => void) => (next: T) => {
    set(next);
    setConfirmed(false);
  };
  const submit = () => {
    if (ready) save.mutate(`${effectiveChannel}:${reference.trim() || ownNumber}`);
  };

  return {
    isCashOnly, effectiveChannel, holder, reference, value, confirmed, amountMismatch, needsReference, ready, save, submit,
    setConfirmed, changeChannel,
    changeHolder: unconfirmAfter(setHolder),
    changeValue: unconfirmAfter(setValue),
    changeReference: unconfirmAfter(setReference),
  };
}

export type StaffReceiptState = ReturnType<typeof useStaffReceipt>;
