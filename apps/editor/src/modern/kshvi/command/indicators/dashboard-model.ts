import { COMMAND_INDICATORS, type CommandIndicatorGroup, type IndicatorHistory, type IndicatorStatus } from '@def-ops/kshvi/command';
import { CHART_CATALOG, type ChartSpec } from './chart-catalog';
import type { IndicatorView } from './indicator-model';

export type DashboardTileId =
  | 'PERSONNEL' | 'EQUIPMENT' | 'FIRE' | 'SUPPLY' | 'PLAN' | 'SKY'
  | 'COMMS' | 'INTEL' | 'ENEMY' | 'TERRAIN' | 'MEDICAL' | 'MORALE';

export type DashboardTileSpec = Readonly<{
  id: DashboardTileId;
  title: string;
  groups: readonly CommandIndicatorGroup[];
  /** Первый показатель, у которого есть значение, выносится крупно. */
  headline: readonly string[];
}>;

export const DASHBOARD_TILES: readonly DashboardTileSpec[] = [
  { id: 'PERSONNEL', title: 'Личный состав', groups: ['Личный состав'], headline: ['personnel.combat_ready', 'personnel.strength'] },
  { id: 'EQUIPMENT', title: 'Техника', groups: ['Техника'], headline: ['equipment.ready'] },
  { id: 'FIRE', title: 'Огонь', groups: ['Огонь'], headline: ['fire.ammoSalvos'] },
  { id: 'SUPPLY', title: 'ГСМ и подвоз', groups: ['ГСМ и подвоз'], headline: ['supply.fuelMinKm', 'supply.convoys'] },
  { id: 'PLAN', title: 'Темп, план и штаб', groups: ['Темп и план', 'Нагрузка штаба', 'Боевой потенциал'], headline: ['tempo.plan_percent', 'tempo.advance_kmh'] },
  { id: 'SKY', title: 'Небо и ПВО', groups: ['Небо', 'ПВО'], headline: ['ad-readiness', 'sky-density-over-own'] },
  { id: 'COMMS', title: 'РЭБ и связь', groups: ['РЭБ и связь'], headline: ['comms.connectedShare'] },
  { id: 'INTEL', title: 'Разведка', groups: ['Разведка и осведомлённость'], headline: ['intel.contactCount', 'intel.contactAgeMin'] },
  { id: 'ENEMY', title: 'Противник', groups: ['Противник по своим сведениям'], headline: ['enemy.forces_estimated', 'enemy.counterattack_risk'] },
  { id: 'TERRAIN', title: 'Местность и инженерия', groups: ['Погода и местность', 'Инженерия'], headline: ['terrain.visibility', 'routes-closed'] },
  { id: 'MEDICAL', title: 'Медицина', groups: ['Медицина'], headline: ['medical.casualties', 'medical.beds_available'] },
  { id: 'MORALE', title: 'Морально-психологическое состояние', groups: ['Морально-психологическое состояние'], headline: ['morale-side'] },
];

export type DashboardTileData = Readonly<{
  spec: DashboardTileSpec;
  views: readonly IndicatorView[];
  headline: IndicatorView | null;
  secondary: readonly IndicatorView[];
  counts: Readonly<Record<IndicatorStatus, number>>;
  worst: IndicatorStatus;
  spark: readonly number[];
  highlighted: boolean;
}>;

const SEVERITY: readonly IndicatorStatus[] = ['BREAK', 'WARN', 'OK', 'NO_PLAN', 'UNKNOWN'];
const SPARK_POINTS = 40;

function sparkOf(history: IndicatorHistory | null, indicatorId: string): number[] {
  if (!history) return [];
  const values: number[] = [];
  for (const sample of history.samples) {
    const value = sample.values[indicatorId];
    if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
  }
  if (values.length <= SPARK_POINTS) return values;
  const step = values.length / SPARK_POINTS;
  return Array.from({ length: SPARK_POINTS }, (_, i) => values[Math.floor(i * step)]!);
}

export function buildDashboard(
  views: readonly IndicatorView[],
  history: IndicatorHistory | null,
): readonly DashboardTileData[] {
  return DASHBOARD_TILES.map(spec => {
    const own = views.filter(view => spec.groups.includes(view.group));
    const byId = new Map(own.map(view => [view.id, view]));
    const headline = spec.headline.map(id => byId.get(id)).find(view => view && view.value !== null)
      ?? own.find(view => view.value !== null)
      ?? null;
    const secondary = own
      .filter(view => view !== headline && view.value !== null)
      .sort((a, b) => SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status))
      .slice(0, 3);
    const counts = { OK: 0, WARN: 0, BREAK: 0, NO_PLAN: 0, UNKNOWN: 0 } as Record<IndicatorStatus, number>;
    for (const view of own) counts[view.status] += 1;
    const worst = SEVERITY.find(status => counts[status] > 0) ?? 'UNKNOWN';
    return {
      spec,
      views: own,
      headline,
      secondary,
      counts,
      worst,
      spark: headline ? sparkOf(history, headline.id) : [],
      highlighted: own.some(view => view.highlighted),
    };
  });
}

export function chartsForTile(spec: DashboardTileSpec): readonly ChartSpec[] {
  const ids = new Set(COMMAND_INDICATORS.filter(item => spec.groups.includes(item.group)).map(item => item.id));
  return CHART_CATALOG.filter(chart => chart.indicatorIds.some(id => ids.has(id)));
}
