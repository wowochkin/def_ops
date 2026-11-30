import {
  COMMAND_INDICATORS,
  classifyIndicator,
  type CommandIndicatorGroup,
  type IndicatorHistory,
  type IndicatorStatus,
  INDICATOR_POLARITY,
  planValueAt,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { formatDelta, formatIndicatorValue } from './indicator-format';

export type TrendDirection = 'UP' | 'DOWN' | 'FLAT';
export const STALE_AFTER_OPERATIONAL_MINUTES = 15;

export type IndicatorView = Readonly<{
  id: string;
  group: CommandIndicatorGroup;
  title: string;
  unit: string;
  value: number | null;
  valueText: string;
  unitText: string;
  delta: number | null;
  deltaText: string | null;
  trend: TrendDirection | null;
  status: IndicatorStatus;
  planValue: number | null;
  stale: boolean;
  staleMinutes: number | null;
  highlighted: boolean;
  justBroke: boolean;
}>;

const MS_PER_OPERATIONAL_MINUTE = 60_000;

function catalogById() {
  return new Map(COMMAND_INDICATORS.map(item => [item.id, item]));
}

function lastCheckpointValue(history: IndicatorHistory | null, indicatorId: string): number | null | undefined {
  if (!history) return undefined;
  for (let index = history.samples.length - 1; index >= 0; index -= 1) {
    const sample = history.samples[index]!;
    if (!sample.isCheckpoint) continue;
    if (!Object.hasOwn(sample.values, indicatorId)) return undefined;
    return sample.values[indicatorId] ?? null;
  }
  return undefined;
}

function knownHistoryValues(history: IndicatorHistory | null, indicatorId: string): readonly number[] {
  if (!history) return [];
  const out: number[] = [];
  for (const sample of history.samples) {
    if (!Object.hasOwn(sample.values, indicatorId)) continue;
    const value = sample.values[indicatorId];
    if (value === null) continue;
    out.push(value);
  }
  return out;
}

function computeTrend(history: IndicatorHistory | null, indicatorId: string): TrendDirection | null {
  const values = knownHistoryValues(history, indicatorId);
  const recent = values.slice(-6);
  if (recent.length < 2) return null;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const threshold = 0.01 * Math.max(Math.abs(first), 1);
  const change = last - first;
  if (Math.abs(change) <= threshold) return 'FLAT';
  return change > 0 ? 'UP' : 'DOWN';
}

function staleOf(at: string, clockNow: string): { stale: boolean; staleMinutes: number | null } {
  const ageMs = Date.parse(clockNow) - Date.parse(at);
  const minutes = Math.floor(ageMs / MS_PER_OPERATIONAL_MINUTE);
  if (minutes <= STALE_AFTER_OPERATIONAL_MINUTES) {
    return { stale: false, staleMinutes: null };
  }
  return { stale: true, staleMinutes: minutes };
}

function viewsEqual(left: IndicatorView, right: IndicatorView): boolean {
  return left.id === right.id
    && left.group === right.group
    && left.title === right.title
    && left.unit === right.unit
    && left.value === right.value
    && left.valueText === right.valueText
    && left.unitText === right.unitText
    && left.delta === right.delta
    && left.deltaText === right.deltaText
    && left.trend === right.trend
    && left.status === right.status
    && left.planValue === right.planValue
    && left.stale === right.stale
    && left.staleMinutes === right.staleMinutes
    && left.highlighted === right.highlighted
    && left.justBroke === right.justBroke;
}

function buildOneView(
  catalogId: string,
  projection: Pick<SideProjection, 'indicators' | 'plan' | 'clock' | 'sideId'>,
  history: IndicatorHistory | null,
  highlighted: ReadonlySet<string>,
  previous: IndicatorView | undefined,
): IndicatorView | null {
  const catalog = catalogById().get(catalogId);
  if (!catalog) return null;
  const row = projection.indicators.find(item => item.indicatorId === catalogId);
  if (!row) return null;

  const formatted = formatIndicatorValue(row.value, catalog.unit);
  const planValue = planValueAt(projection.plan, projection.sideId, catalogId, projection.clock.now);
  const polarity = INDICATOR_POLARITY[catalogId] ?? 'NEUTRAL';
  const status = classifyIndicator({ value: row.value, plan: planValue, polarity });

  const checkpointValue = lastCheckpointValue(history, catalogId);
  const delta = row.value === null || checkpointValue === undefined || checkpointValue === null
    ? null
    : row.value - checkpointValue;

  const { stale, staleMinutes } = staleOf(row.at, projection.clock.now);
  const trend = computeTrend(history, catalogId);
  const justBroke = status === 'BREAK' && previous?.status !== 'BREAK';

  const next: IndicatorView = {
    id: catalogId,
    group: catalog.group,
    title: catalog.title,
    unit: catalog.unit,
    value: row.value,
    valueText: formatted.text,
    unitText: formatted.unit,
    delta,
    deltaText: formatDelta(delta),
    trend,
    status,
    planValue,
    stale,
    staleMinutes,
    highlighted: highlighted.has(catalogId),
    justBroke,
  };

  if (previous && viewsEqual(previous, next)) return previous;
  return next;
}

export function buildIndicatorViews(input: Readonly<{
  projection: Pick<SideProjection, 'indicators' | 'plan' | 'clock' | 'sideId'>;
  history: IndicatorHistory | null;
  highlighted: ReadonlySet<string>;
  previous: ReadonlyMap<string, IndicatorView> | null;
}>): readonly IndicatorView[] {
  const present = new Set(input.projection.indicators.map(item => item.indicatorId));
  const views: IndicatorView[] = [];
  for (const item of COMMAND_INDICATORS) {
    if (!present.has(item.id)) continue;
    const view = buildOneView(item.id, input.projection, input.history, input.highlighted, input.previous?.get(item.id));
    if (view) views.push(view);
  }
  return views;
}