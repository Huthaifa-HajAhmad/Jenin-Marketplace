import type { DisputeServiceDeps } from './dispute-context';
import { openDisputeCase as openCase } from './dispute-intake';
import { addDisputeResponse as respond, acceptMutualAgreement as agree } from './dispute-responses';
import { adjudicateDisputeCase as decide } from './dispute-decisions';
import { submitDisputeAppeal as appeal, resolveDisputeAppeal as resolve } from './dispute-appeals';

export { listAccessibleOrdersForDisputes } from './dispute-intake';
export { getDisputeCaseDetail, listDisputeCases } from './dispute-queries';
export { getBuyerReliabilityView, recordBuyerReliabilityEvent } from './dispute-reliability';

// Save each case change and its effect on the seller's balance together.
function atomicChange<Args extends unknown[], Result>(
  change: (deps: DisputeServiceDeps, ...args: Args) => Result,
) {
  return (deps: DisputeServiceDeps, ...args: Args) =>
    deps.sqlite.transaction(() => change(deps, ...args)).immediate();
}

export const openDisputeCase = atomicChange(openCase);
export const addDisputeResponse = atomicChange(respond);
export const acceptMutualAgreement = atomicChange(agree);
export const adjudicateDisputeCase = atomicChange(decide);
export const submitDisputeAppeal = atomicChange(appeal);
export const resolveDisputeAppeal = atomicChange(resolve);
