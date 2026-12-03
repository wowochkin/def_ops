import {
  COMMAND_INDICATORS,
  FORECAST_V1,
  historySeries,
  INDICATOR_POLARITY,
  INDICATOR_STATUS_V1,
  planValueAt,
  type IndicatorHistory,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { MULTI_SERIES_COLORS } from '../palette';
import { bandPath, type SeriesPoint } from './chart-geometry';
import {
  aggregateByDirection,
  contactAgeBuckets,
  contactConfidenceBuckets,
  equipmentByType,
} from './aggregates';
import type { ChartData, ChartSpec } from './chart-catalog';
import type { IndicatorView } from './indicator-model';
import type { ForecastBand } from './charts/LineChart';
import type { HeatCell } from './charts/HeatMatrix';
import type { SparkRow } from './charts/SparklineTable';

const CATALOG_BY_ID = new Map(COMMAND_INDICATORS.map(item => [item.id, item]));

function catalogTitle(id: string): string {
  return CATALOG_BY_ID.get(id)?.title ?? id;
}

function catalogUnit(id: string): string {
  return CATALOG_BY_ID.get(id)?.unit ?? '';
}

function seriesHasKnown(points: readonly SeriesPoint[]): boolean {
  return points.some(([, y]) => y !== null);
}

function anySeriesKnown(rows: readonly (readonly SeriesPoint[])[]): boolean {
  return rows.some(seriesHasKnown);
}

function planSeries(
  history: IndicatorHistory,
  projection: SideProjection,
  indicatorId: string,
): readonly SeriesPoint[] {
  const points: SeriesPoint[] = [];
  for (const sample of history.samples) {
  if (!Object.hasOwn(sample.values, indicatorId)) continue;
    const plan = planValueAt(projection.plan, projection.sideId, indicatorId, sample.at);
    points.push([Date.parse(sample.at), plan]);
  }
  return points;
}

type DrawnForecast = ForecastBand & { members: number };

function forecastBand(projection: SideProjection, indicatorId: string): DrawnForecast | null {
  const forecast = projection.forecast;
  if (!forecast || !Object.hasOwn(forecast.series, indicatorId)) return null;
  const line: SeriesPoint[] = [];
  const low: SeriesPoint[] = [];
  const high: SeriesPoint[] = [];
  for (const point of forecast.series[indicatorId]!) {
    const x = Date.parse(point.at);
    line.push([x, point.value]);
    low.push([x, point.low]);
    high.push([x, point.high]);
  }
  if (bandPath(high, low, value => value, value => value) === '') return null;
  return { line, low, high, members: forecast.members };
}

function forecastAfterFact(forecast: DrawnForecast | null, fact: readonly SeriesPoint[]): DrawnForecast | null {
  if (!forecast) return null;
  let afterX: number | null = null;
  for (const [x, y] of fact) {
    if (y !== null) afterX = x;
  }
  if (afterX === null) return null;
  const limit = afterX;
  const line = forecast.line.filter(([x]) => x > limit);
  const low = forecast.low.filter(([x]) => x > limit);
  const high = forecast.high.filter(([x]) => x > limit);
  if (bandPath(high, low, value => value, value => value) === '') return null;
  return { line, low, high, members: forecast.members };
}

function lastKnownValue(history: IndicatorHistory, indicatorId: string): number | null {
  const series = historySeries(history, indicatorId);
  for (let index = series.length - 1; index >= 0; index -= 1) {
    const value = series[index]![1];
    if (value !== null) return value;
  }
  return null;
}

function checkpointSamples(history: IndicatorHistory): readonly IndicatorHistory['samples'][number][] {
  return history.samples.filter(sample => sample.isCheckpoint);
}

function absoluteShortfall(
  fact: number,
  plan: number,
  polarity: (typeof INDICATOR_POLARITY)[string],
): number | null {
  if (polarity === 'NEUTRAL') return null;
  const scale = Math.max(Math.abs(plan), INDICATOR_STATUS_V1.scaleFloor);
  const shortfall = polarity === 'HIGHER_BETTER'
    ? (plan - fact) / scale
    : (fact - plan) / scale;
  return Math.abs(shortfall);
}

function signedGapLabel(fact: number, plan: number): string {
  const scale = Math.max(Math.abs(plan), INDICATOR_STATUS_V1.scaleFloor);
  const pct = Math.round(((fact - plan) / scale) * 100);
  if (pct > 0) return `+${pct} %`;
  if (pct < 0) return `${String(pct).replace('-', '\u2212')} %`;
  return '0 %';
}

function buildHistoryLine(
  spec: ChartSpec,
  history: IndicatorHistory,
  projection: SideProjection,
): ChartData {
  const primary = spec.indicatorIds[0]!;
  const fact = historySeries(history, primary);
  const plan = planSeries(history, projection, primary);
  const forecast = spec.forecast ? forecastBand(projection, primary) : null;
  const ready = seriesHasKnown(fact) || (forecast !== null && seriesHasKnown(forecast.line));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: {
      series: [
        { id: primary, label: 'Факт', role: 'FACT', points: fact },
        { id: 'plan', label: 'План', role: 'PLAN', points: plan },
      ],
      forecast,
      unit: spec.unit,
      fill: spec.kind === 'AREA',
      title: spec.title,
    },
  };
}

function buildHistoryMultiArea(
  spec: ChartSpec,
  history: IndicatorHistory,
): ChartData {
  const units = spec.indicatorIds.map(catalogUnit);
  const distinctUnits = new Set(units.filter(unit => unit.length > 0));
  const splitUnits = distinctUnits.size > 1;
  const series = spec.indicatorIds.map((id, index) => ({
    id,
    label: catalogTitle(id),
    role: 'FACT' as const,
    unit: catalogUnit(id),
    color: splitUnits ? MULTI_SERIES_COLORS[index % MULTI_SERIES_COLORS.length] : undefined,
    points: historySeries(history, id),
  }));
  const ready = anySeriesKnown(series.map(item => item.points));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: {
      series,
      forecast: null,
      unit: splitUnits ? '' : spec.unit,
      fill: true,
      title: spec.title,
    },
  };
}

function buildGauge(spec: ChartSpec, history: IndicatorHistory): ChartData {
  const indicatorId = spec.indicatorIds[0]!;
  const value = lastKnownValue(history, indicatorId);
  return {
    state: value === null ? 'no-data' : 'ready',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: {
      value,
      min: 0,
      max: spec.unit === '%' ? 100 : Math.max(value ?? 0, 1),
      unit: spec.unit,
      title: spec.title,
    },
  };
}

function buildHistoryBarLatestFixed(spec: ChartSpec, history: IndicatorHistory): ChartData {
  const data = spec.indicatorIds.map((id) => {
    const short = catalogTitle(id);
    return { label: short.length > 18 ? `${short.slice(0, 16)}…` : short, value: lastKnownValue(history, id) };
  });
  const ready = data.some(row => row.value !== null);
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { data, unit: spec.unit, title: spec.title },
  };
}

function buildHistoryStackedTimeline(
  spec: ChartSpec,
  history: IndicatorHistory,
  labels: readonly string[],
): ChartData {
  const samples = history.samples.filter(sample =>
    spec.indicatorIds.some(id => Object.hasOwn(sample.values, id)),
  );
  const data = samples.map(sample => ({
    label: sample.isCheckpoint ? `КТ ${sample.checkpointIndex}` : `т ${sample.tick}`,
    parts: spec.indicatorIds.map((id, partIndex) => ({
      key: id,
      label: labels[partIndex] ?? catalogTitle(id),
      value: Object.hasOwn(sample.values, id) ? (sample.values[id] ?? null) : null,
    })),
  }));
  const ready = data.some(row => row.parts.some(part => part.value !== null));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { data, unit: spec.unit, title: spec.title },
  };
}

function buildPlanFact(spec: ChartSpec, history: IndicatorHistory, projection: SideProjection): ChartData {
  const indicatorId = spec.indicatorIds[0]!;
  const fact = historySeries(history, indicatorId);
  const plan = planSeries(history, projection, indicatorId);
  const forecast = spec.forecast ? forecastAfterFact(forecastBand(projection, indicatorId), fact) : null;
  const polarity = INDICATOR_POLARITY[indicatorId] ?? 'NEUTRAL';
  const objectives = new Map(projection.objectives.map(item => [item.id, item.title]));
  const checkpoints = projection.checkpoints.map(cp => ({
    x: Date.parse(cp.at),
    index: cp.index,
    broken: cp.brokenObjectiveIds.map(id => objectives.get(id) ?? id),
  }));
  const ready = seriesHasKnown(fact) || (forecast !== null && seriesHasKnown(forecast.line));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: {
      fact,
      plan,
      forecast,
      unit: spec.unit,
      polarity,
      tolerance: INDICATOR_STATUS_V1.warnShortfall,
      checkpoints,
      title: spec.title,
    },
  };
}

function buildSparkTable(
  spec: ChartSpec,
  history: IndicatorHistory,
  views: ReadonlyMap<string, IndicatorView>,
): ChartData {
  const rows: SparkRow[] = spec.indicatorIds.map((id) => {
    const view = views.get(id);
    return {
      id,
      label: view?.title ?? catalogTitle(id),
      unit: view?.unit ?? catalogUnit(id),
      valueText: view?.valueText ?? 'нет данных',
      deltaText: view?.deltaText ?? null,
      status: view?.status ?? 'UNKNOWN',
      points: historySeries(history, id),
    };
  // Строки без значения и без истории не выводятся: модель по ним ничего не дала.
  }).filter(row => row.valueText !== 'нет данных' || seriesHasKnown(row.points));
  const ready = rows.some(row => seriesHasKnown(row.points) || row.valueText !== 'нет данных');
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { rows, title: spec.title },
  };
}

function buildUnitsPersonnelStacked(spec: ChartSpec, projection: SideProjection): ChartData {
  const dirs = aggregateByDirection(projection.ownUnits, projection.directions);
  const data = dirs.map(dir => ({
    label: dir.name,
    parts: [
      { key: 'strength', label: 'В строю', value: dir.strength },
      { key: 'wounded', label: 'Раненые', value: dir.wounded },
      { key: 'killed', label: 'Убитые', value: dir.killed },
    ],
  }));
  const ready = data.some(row => row.parts.some(part => part.value !== null && part.value > 0));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { data, unit: spec.unit, title: spec.title },
  };
}

const EQUIPMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  tank: 'Танки',
  arty: 'Артиллерия',
  ifv: 'БМП и БТР',
};

function equipmentTypeBarLabel(key: string): string {
  const mapped = EQUIPMENT_TYPE_LABELS[key];
  if (mapped) return mapped;
  if (/[A-Za-z]/.test(key) || /^[0-9a-f-]{20,}$/i.test(key)) return 'Прочая техника';
  return key;
}

function buildUnitsEquipmentStacked(spec: ChartSpec, projection: SideProjection): ChartData {
  const rows = equipmentByType(projection.ownUnits);
  // Типы без известного названия сводятся в одну строку, а не повторяют подпись.
  const byLabel = new Map<string, { ready: number; damaged: number; destroyed: number }>();
  for (const row of rows) {
    const label = equipmentTypeBarLabel(row.type);
    const sum = byLabel.get(label) ?? { ready: 0, damaged: 0, destroyed: 0 };
    sum.ready += row.ready ?? 0;
    sum.damaged += row.damaged ?? 0;
    sum.destroyed += row.destroyed ?? 0;
    byLabel.set(label, sum);
  }
  const data = [...byLabel].map(([label, row]) => ({
    label,
    parts: [
      { key: 'ready', label: 'Исправна', value: row.ready },
      { key: 'damaged', label: 'Повреждена', value: row.damaged },
      { key: 'destroyed', label: 'Уничтожена', value: row.destroyed },
    ],
  }));
  const ready = data.some(item => item.parts.some(part => part.value !== null && part.value > 0));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { data, unit: spec.unit, title: spec.title },
  };
}

function buildUnitsMoraleBar(spec: ChartSpec, projection: SideProjection): ChartData {
  const dirs = aggregateByDirection(projection.ownUnits, projection.directions);
  const data = dirs.map((dir) => {
    const unknownShare = Math.round((1 - dir.moraleKnownShare) * 100);
    const suffix = unknownShare > 0 ? ` (неизв. ${unknownShare} %)` : '';
    return {
      label: `${dir.name}${suffix}`,
      value: dir.moraleKnown,
    };
  });
  const ready = data.some(row => row.value !== null);
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { data, unit: spec.unit, title: spec.title },
  };
}

function buildCommsHeat(spec: ChartSpec, projection: SideProjection): ChartData {
  const dirs = aggregateByDirection(projection.ownUnits, projection.directions);
  const columns = ['На связи', 'Ухудшена', 'Потеряна'] as const;
  const cells: HeatCell[][] = dirs.map(dir => {
    const total = dir.commsConnected + dir.commsDegraded + dir.commsLost;
    const share = (count: number): number | null => (total > 0 ? count / total : null);
    return [
      { value: share(dir.commsConnected), text: String(dir.commsConnected) },
      { value: share(dir.commsDegraded), text: String(dir.commsDegraded) },
      { value: share(dir.commsLost), text: String(dir.commsLost) },
    ];
  });
  const ready = cells.some(row => row.some(cell => cell.value !== null && cell.value > 0));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: {
      rows: dirs.map(dir => dir.name),
      columns: [...columns],
      cells,
      title: spec.title,
      unit: spec.unit,
    },
  };
}

function buildPlanDeviationHeat(
  spec: ChartSpec,
  history: IndicatorHistory,
  projection: SideProjection,
): ChartData {
  const checkpoints = checkpointSamples(history);
  const rows = spec.indicatorIds.map(id => catalogTitle(id));
  const columns = checkpoints.map(sample => `КТ ${sample.checkpointIndex}`);
  const cells: HeatCell[][] = spec.indicatorIds.map((id) => {
    const polarity = INDICATOR_POLARITY[id] ?? 'NEUTRAL';
    return checkpoints.map((sample) => {
      if (!Object.hasOwn(sample.values, id)) return { value: null, text: '?' };
      const fact = sample.values[id] ?? null;
      const plan = planValueAt(projection.plan, projection.sideId, id, sample.at);
      if (fact === null || plan === null) return { value: null, text: '?' };
      const magnitude = absoluteShortfall(fact, plan, polarity);
      if (magnitude === null) return { value: null, text: '?' };
      return { value: magnitude, text: signedGapLabel(fact, plan) };
    });
  });
  const ready = cells.some(row => row.some(cell => cell.value !== null));
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { rows, columns, cells, title: spec.title, unit: spec.unit },
  };
}

function buildContactsBar(spec: ChartSpec, projection: SideProjection): ChartData {
  const data = spec.id === 'intel-contact-age'
    ? contactAgeBuckets(projection.contacts, projection.clock.now)
    : contactConfidenceBuckets(projection.contacts);
  const ready = projection.contacts.length > 0;
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { data, unit: spec.unit, title: spec.title },
  };
}

function buildObjectivesStacked(spec: ChartSpec, projection: SideProjection): ChartData {
  const broken = new Set(projection.checkpoints.flatMap(cp => cp.brokenObjectiveIds));
  const names = new Map(projection.directions.map(item => [item.id, item.name]));
  const buckets = new Map<string, { failed: number; active: number }>();

  for (const objective of projection.objectives) {
    if (objective.sideId !== projection.sideId) continue;
    const key = objective.directionId;
    const slot = buckets.get(key) ?? { failed: 0, active: 0 };
    if (broken.has(objective.id)) slot.failed += 1;
    else slot.active += 1;
    buckets.set(key, slot);
  }

  const data = [...buckets.entries()]
    .sort(([a], [b]) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b, 'ru'))
    .map(([directionId, counts]) => ({
      label: names.get(directionId) ?? directionId,
      parts: [
        { key: 'failed', label: 'Сорваны', value: counts.failed },
        { key: 'active', label: 'Исполняются', value: counts.active },
      ],
    }));

  const ready = data.length > 0;
  return {
    state: ready ? 'ready' : 'no-data',
    kind: spec.kind,
    indicatorIds: spec.indicatorIds,
    props: { data, unit: spec.unit, title: spec.title },
  };
}

function sparkValueStamp(spec: ChartSpec, projection: SideProjection): number {
  if (spec.kind !== 'SPARKLINE_TABLE') return 0;
  let stamp = 2166136261;
  for (const id of spec.indicatorIds) {
    const row = projection.indicators.find(item => item.indicatorId === id);
    const raw = row?.value;
    const bucket = raw === null || raw === undefined ? 0 : Math.round(raw * 1000) + 1;
    stamp = Math.imul(stamp ^ bucket, 16777619);
  }
  return stamp >>> 0;
}

export function chartSourceVersion(
  spec: ChartSpec,
  input: Readonly<{ projection: SideProjection; history: IndicatorHistory }>,
): number {
  if (spec.source === 'HISTORY') {
    return input.history.samples.length
      + (input.projection.forecast?.computedAtTick ?? 0)
      + input.projection.clock.checkpointIndex
      + sparkValueStamp(spec, input.projection);
  }
  if (spec.source === 'UNITS' || spec.source === 'CONTACTS') {
    return input.projection.clock.tick;
  }
  return input.projection.clock.tick + input.projection.clock.checkpointIndex;
}

export function buildChartData(
  spec: ChartSpec,
  input: Readonly<{ projection: SideProjection; history: IndicatorHistory; views: ReadonlyMap<string, IndicatorView> }>,
): ChartData {
  const { projection, history, views } = input;

  if (spec.source === 'CONTACTS') {
    return buildContactsBar(spec, projection);
  }
  if (spec.source === 'OBJECTIVES') {
    return buildObjectivesStacked(spec, projection);
  }
  if (spec.source === 'UNITS') {
    if (spec.id === 'forces-personnel-directions') return buildUnitsPersonnelStacked(spec, projection);
    if (spec.id === 'forces-equipment-types') return buildUnitsEquipmentStacked(spec, projection);
    if (spec.id === 'forces-morale-directions') return buildUnitsMoraleBar(spec, projection);
    if (spec.id === 'sky-comms-heat') return buildCommsHeat(spec, projection);
  }

  if (spec.kind === 'PLAN_FACT') {
    return buildPlanFact(spec, history, projection);
  }
  if (spec.kind === 'SPARKLINE_TABLE') {
    return buildSparkTable(spec, history, views);
  }
  if (spec.kind === 'HEAT_MATRIX' && spec.id === 'plan-deviation-heat') {
    return buildPlanDeviationHeat(spec, history, projection);
  }
  if (spec.kind === 'GAUGE') {
    return buildGauge(spec, history);
  }
  if (spec.kind === 'BAR' && spec.id === 'fire-engineering-bar') {
    return buildHistoryBarLatestFixed(spec, history);
  }
  if (spec.id === 'fire-evac-stacked') {
    return {
      state: 'no-data',
      kind: spec.kind,
      indicatorIds: spec.indicatorIds,
      props: { data: [], unit: spec.unit, title: spec.title },
    };
  }
  if (spec.kind === 'STACKED_BAR' && spec.id === 'sky-ad-stacked') {
    return buildHistoryStackedTimeline(spec, history, ['Сбитые', 'Пропущенные']);
  }
  if (spec.kind === 'LINE' || (spec.kind === 'AREA' && spec.indicatorIds.length === 1)) {
    return buildHistoryLine(spec, history, projection);
  }
  if (spec.kind === 'AREA' && spec.indicatorIds.length > 1) {
    return buildHistoryMultiArea(spec, history);
  }

  return buildHistoryLine(spec, history, projection);
}

export { FORECAST_V1 };