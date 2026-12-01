import { COMMAND_MORALE } from '../morale/coefficients';
import { MORALE_CAUSE_LABELS, moraleBand, type MoraleCauseId } from '../morale';
import type { OperationState } from '../operation/types';
import { DEBRIEF_RULES } from './rules';
import {
  decisionIdOf,
  failureCauseOf,
  failureTextOf,
  failureUnitIdsOf,
  moraleChangeOf,
  moraleCausesOf,
} from './fact-payloads';
import type { MoraleChain, MoraleLink } from './types';

function isMoraleCauseId(cause: string): cause is MoraleCauseId {
  return cause in MORALE_CAUSE_LABELS;
}

function moraleAssumptionIds(state: OperationState, sideId: string): readonly string[] {
  const ids = new Set<string>([COMMAND_MORALE.assumptionId]);
  const tracks = state.morale?.tracks ?? {};
  for (const unit of Object.values(state.units)) {
    if (unit.sideId !== sideId) continue;
    const track = tracks[unit.id];
    if (track?.initialAssumptionId) ids.add(track.initialAssumptionId);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

function notableMoraleLink(fact: OperationState['journal'][number]): boolean {
  const change = moraleChangeOf(fact);
  if (!change) return false;
  if (Math.abs(change.to - change.from) >= DEBRIEF_RULES.moraleLinkMinDelta) return true;
  return moraleBand(change.from) !== moraleBand(change.to);
}

export function buildMoraleChain(final: OperationState, sideId: string): MoraleChain {
  const links: MoraleLink[] = [];
  for (const fact of final.journal) {
    if (fact.sideId !== sideId || fact.type !== 'morale.changed') continue;
    if (!notableMoraleLink(fact)) continue;
    const change = moraleChangeOf(fact)!;
    const unit = final.units[change.unitId];
    const causes = moraleCausesOf(fact).map(row => ({
      cause: row.cause,
      label: isMoraleCauseId(row.cause) ? MORALE_CAUSE_LABELS[row.cause] : row.cause,
      delta: row.delta,
      ref: row.ref,
    }));
    links.push({
      seq: fact.seq,
      at: fact.at,
      unitId: change.unitId,
      unitName: unit?.name ?? change.unitId,
      from: change.from,
      to: change.to,
      causes,
    });
  }
  links.sort((a, b) => a.seq - b.seq || a.at.localeCompare(b.at) || a.unitId.localeCompare(b.unitId));

  const delayedDecisions: MoraleChain['delayedDecisions'][number][] = [];
  for (const decision of Object.values(final.decisions)) {
    if (decision.sideId !== sideId) continue;
    const delay = decision.moraleApplied?.delayMinutes ?? 0;
    if (delay <= 0) continue;
    delayedDecisions.push({
      decisionId: decision.id,
      delayMinutes: delay,
      worstBand: decision.moraleApplied?.worstBand ?? null,
    });
  }
  delayedDecisions.sort((a, b) => a.decisionId.localeCompare(b.decisionId));

  const refusals: MoraleChain['refusals'][number][] = [];
  for (const fact of final.journal) {
    if (fact.sideId !== sideId || fact.type !== 'decision.failed') continue;
    if (failureCauseOf(fact) !== 'MORALE_REFUSAL') continue;
    const decisionId = decisionIdOf(fact);
    if (!decisionId) continue;
    const text = failureTextOf(fact);
    refusals.push({
      decisionId,
      at: fact.at,
      unitIds: [...failureUnitIdsOf(fact)].sort((a, b) => a.localeCompare(b)),
      text: text ?? '',
    });
  }
  refusals.sort((a, b) => a.at.localeCompare(b.at) || a.decisionId.localeCompare(b.decisionId));

  const unknownUnitIds = Object.values(final.units)
    .filter(unit => unit.sideId === sideId && unit.morale === null)
    .map(unit => unit.id)
    .sort((a, b) => a.localeCompare(b));

  return {
    links,
    delayedDecisions,
    refusals,
    unknownUnitIds,
    assumptionIds: moraleAssumptionIds(final, sideId),
  };
}