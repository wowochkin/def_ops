import { COMMAND_INDICATORS } from '../indicator-catalog';
import { moraleSummary } from '../morale/summary';
import type { OperationState } from '../operation/types';
import type { IndicatorValue } from './compute';

export const MORALE_INDICATOR_IDS = new Set([
  'morale-side',
  'morale-direction-min',
  'morale-trend',
  'morale-low-units',
  'morale-refusals',
  'morale-unknown-share',
]);

function unitFor(id: string): string {
  return COMMAND_INDICATORS.find(item => item.id === id)?.unit ?? '';
}

export function moraleIndicators(state: OperationState, sideId: string): readonly IndicatorValue[] {
  const at = new Date(state.clock.now).toISOString();
  const summary = moraleSummary(state, sideId);

  const directionValues = Object.values(summary.directions)
    .map(item => item.value)
    .filter((value): value is number => value !== null);
  const directionMin = directionValues.length > 0 ? Math.min(...directionValues) : null;

  const trend = summary.side.value !== null && summary.atCheckpoint !== null
    ? Math.round((summary.side.value - summary.atCheckpoint) * 10) / 10
    : null;

  const knownShare = summary.side.knownShare;
  const unknownShare = knownShare === null ? null : Math.round(100 * (1 - knownShare) * 10) / 10;

  const refusals = state.morale?.refusals[sideId] ?? 0;

  const rows: readonly (readonly [string, number | null])[] = [
    ['morale-side', summary.side.value],
    ['morale-direction-min', directionMin],
    ['morale-trend', trend],
    ['morale-low-units', summary.side.lowUnitCount + summary.side.criticalUnitCount],
    ['morale-refusals', refusals],
    ['morale-unknown-share', unknownShare],
  ];

  return rows.map(([indicatorId, value]) => ({
    indicatorId,
    value,
    unit: unitFor(indicatorId),
    at,
  }));
}