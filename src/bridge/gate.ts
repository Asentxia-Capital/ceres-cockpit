import type {
  GateDecision,
  HealthResponse,
  SpxStateFrame,
  SpxwLadderResponse,
  SpxwPlanResponse,
} from './types';

export interface GateInput {
  offline: boolean;
  health: HealthResponse | null;
  state: SpxStateFrame | null;
  ladder: SpxwLadderResponse | null;
  plan: SpxwPlanResponse | null;
  authRequired?: boolean;
  invalidationReason?: string | null;
  invalidationReasons?: readonly string[];
  expiredReason?: string | null;
  resnapshotReason?: string | null;
}

function push(reasons: string[], reason: string | null | undefined): void {
  if (reason && !reasons.includes(reason)) reasons.push(reason);
}

/**
 * Fail closed unless every live payload is GREEN, in-distribution, and admitted.
 * Reasons are copied from the bridge. Nothing here is invented from prices.
 */
export function evaluateGate(input: GateInput): GateDecision {
  const reasons: string[] = [];
  if (input.authRequired) {
    return {
      closed: true,
      reasons: ['v2-auth-required'],
      showLadder: false,
      showPlan: false,
    };
  }
  if (input.offline) {
    return { closed: true, reasons, showLadder: false, showPlan: false };
  }

  push(reasons, input.invalidationReason);
  for (const item of input.invalidationReasons ?? []) push(reasons, item);
  push(reasons, input.expiredReason);
  push(reasons, input.resnapshotReason);

  const sentinels = [
    input.health?.sentinel,
    input.state?.sentinel,
    input.ladder?.sentinel,
    input.plan?.sentinel,
  ];
  if (sentinels.some((name) => name != null && name !== 'GREEN')) {
    push(reasons, input.ladder?.status === 'abstain' ? input.ladder.reason : null);
    push(reasons, input.plan?.status === 'refused' ? input.plan.reason : null);
    if (reasons.length === 0) push(reasons, 'sentinel-not-green');
  }

  if (input.health != null && input.state == null) {
    push(reasons, 'state-null');
  } else if (input.state?.ood_novelty) {
    push(reasons, 'ood_novelty');
  }

  if (input.ladder?.status === 'abstain') push(reasons, input.ladder.reason ?? 'abstain');
  if (input.plan?.status === 'refused') push(reasons, input.plan.reason ?? 'refused');

  const closed = reasons.length > 0;
  return {
    closed,
    reasons,
    showLadder: !closed && input.ladder?.status === 'ok' && input.ladder.rungs.length > 0,
    showPlan: !closed && input.plan?.status === 'ok' && input.plan.plan != null,
  };
}
