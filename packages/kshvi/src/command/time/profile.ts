import type { AutonomyProfile } from '../../../../kshvi-events/src/profile/autonomy-profile';
import type { CommandScenario } from '../command-scenario';
import type { OperationState } from '../operation/types';
import { COMMAND_FLOW } from './coefficients';

export function escalationIntensityAt(curve: CommandScenario['escalation'], at: string): number {
  if (curve.length === 0) return 0;
  const ms = Date.parse(at);
  const sorted = [...curve].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const first = sorted[0]!;
  if (ms <= Date.parse(first.at)) return first.intensity;
  const last = sorted[sorted.length - 1]!;
  if (ms >= Date.parse(last.at)) return last.intensity;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const left = sorted[i]!;
    const right = sorted[i + 1]!;
    const t0 = Date.parse(left.at);
    const t1 = Date.parse(right.at);
    if (ms >= t0 && ms <= t1) {
      const ratio = (ms - t0) / (t1 - t0);
      return left.intensity + ratio * (right.intensity - left.intensity);
    }
  }
  return last.intensity;
}

export function commandModeProfile(
  base: AutonomyProfile,
  input: Readonly<{ intensity: number; sideFactors: Readonly<Record<string, number>> }>,
): AutonomyProfile {
  const { attemptsPerAreaPerOperationalHourAtFull, referenceAttemptsPerHour } = COMMAND_FLOW.events;
  const attemptsPerOperationalHour =
    (attemptsPerAreaPerOperationalHourAtFull * input.intensity * base.settings.attemptsPerOperationalHour) /
    referenceAttemptsPerHour;
  const sides: Record<string, number> = { ...base.intensity.sides };
  for (const [side, factor] of Object.entries(input.sideFactors)) {
    sides[side] = (base.intensity.sides[side] ?? 1) * factor;
  }
  return {
    ...base,
    level: 'CUSTOM',
    settings: {
      ...base.settings,
      attemptsPerOperationalHour,
      intervalMinutes: 5,
      manualApprovalShare: 0,
      maxEventsPerInterval: Math.max(base.settings.maxEventsPerInterval, 40),
      maxEventsPerStage: 1_000_000,
      maxSeverityCost: Math.max(base.settings.maxSeverityCost, 3),
      severityBudgetPerStage: 1_000_000_000,
    },
    intensity: { ...base.intensity, sides },
  };
}

export function reactionFactor(state: OperationState, sideId: string, at: string): number {
  const { reactionPerExecutedDecision, reactionMaxFactor, reactionWindowMinutes } = COMMAND_FLOW.events;
  const windowStart = Date.parse(at) - reactionWindowMinutes * 60_000;
  const atMs = Date.parse(at);
  let n = 0;
  for (const fact of state.journal) {
    if (fact.type !== 'decision.executed' || fact.sideId !== sideId) continue;
    const factMs = Date.parse(fact.at);
    if (factMs > atMs || factMs < windowStart) continue;
    n += 1;
  }
  return Math.min(reactionMaxFactor, 1 + reactionPerExecutedDecision * n);
}