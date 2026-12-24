import type { AdvisoryPlan } from './types';

/** Format a ticket from bridge strings. No premium, IV, or Greek is computed here. */
export function copyTicket(plan: AdvisoryPlan): string {
  const side = plan.right === 'call' ? 'C' : 'P';
  const [first, second] = plan.target_ladder_underlying;
  return [
    `${plan.contract.root} ${plan.contract.expiry} ${plan.contract.strike}${side}`,
    `Premium ${plan.quant_values.premium}`,
    `Stop ${plan.stop_underlying} / Target ${first} / ${second}`,
    plan.size_state,
  ].join(' | ');
}
