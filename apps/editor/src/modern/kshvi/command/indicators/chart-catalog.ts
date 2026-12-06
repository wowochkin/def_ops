import type { CommandIndicatorGroup } from '@def-ops/kshvi/command';

export type ChartKind =
  | 'LINE'
  | 'AREA'
  | 'BAR'
  | 'STACKED_BAR'
  | 'GAUGE'
  | 'HEAT_MATRIX'
  | 'SPARKLINE_TABLE'
  | 'PLAN_FACT';

export const CHART_KIND_LABELS: Readonly<Record<ChartKind, string>> = {
  LINE: 'Линия',
  AREA: 'Область',
  BAR: 'Столбцы',
  STACKED_BAR: 'Составные столбцы',
  GAUGE: 'Шкала',
  HEAT_MATRIX: 'Тепловая матрица',
  SPARKLINE_TABLE: 'Таблица спарклайнов',
  PLAN_FACT: 'План против факта',
};

export type ChartPageId = 'FORCES' | 'FIRE_SUPPLY' | 'SKY_COMMS' | 'INTEL_WEATHER' | 'PLAN_STAFF';

export const CHART_PAGE_GROUPS: Readonly<Record<ChartPageId, readonly CommandIndicatorGroup[]>> = {
  FORCES: ['Личный состав', 'Техника', 'Морально-психологическое состояние'],
  FIRE_SUPPLY: ['Огонь', 'ГСМ и подвоз', 'Инженерия', 'Медицина'],
  SKY_COMMS: ['Небо', 'ПВО', 'РЭБ и связь'],
  INTEL_WEATHER: ['Разведка и осведомлённость', 'Противник по своим сведениям', 'Погода и местность'],
  PLAN_STAFF: ['Темп и план', 'Нагрузка штаба', 'Боевой потенциал'],
};

export type ChartSource = 'HISTORY' | 'UNITS' | 'CONTACTS' | 'OBJECTIVES';

export type ChartSpec = Readonly<{
  id: string;
  page: ChartPageId;
  kind: ChartKind;
  title: string;
  unit: string;
  source: ChartSource;
  indicatorIds: readonly string[];
  forecast: boolean;
}>;

export type ChartData = Readonly<{
  state: 'ready' | 'no-data';
  kind: ChartKind;
  props: unknown;
  indicatorIds: readonly string[];
}>;

export const CHART_CATALOG: readonly ChartSpec[] = [
  {
    id: 'forces-strength-line',
    page: 'FORCES',
    kind: 'LINE',
    title: 'В строю',
    unit: 'чел.',
    source: 'HISTORY',
    indicatorIds: ['personnel.strength'],
    forecast: true,
  },
  {
    id: 'forces-losses-area',
    page: 'FORCES',
    kind: 'AREA',
    title: 'Потери накопительно (убитые и раненые)',
    unit: 'чел.',
    source: 'HISTORY',
    indicatorIds: ['personnel.killed', 'personnel.wounded'],
    forecast: false,
  },
  {
    id: 'forces-personnel-directions',
    page: 'FORCES',
    kind: 'STACKED_BAR',
    title: 'Личный состав по направлениям',
    unit: 'чел.',
    source: 'UNITS',
    indicatorIds: ['personnel.combat_ready', 'personnel.wounded', 'personnel.killed'],
    forecast: false,
  },
  {
    id: 'forces-equipment-types',
    page: 'FORCES',
    kind: 'STACKED_BAR',
    title: 'Техника по типам',
    unit: 'ед.',
    source: 'UNITS',
    indicatorIds: ['equipment.ready', 'equipment.destroyed'],
    forecast: false,
  },
  {
    id: 'forces-morale-directions',
    page: 'FORCES',
    kind: 'BAR',
    title: 'МПС по направлениям',
    unit: '%',
    source: 'UNITS',
    indicatorIds: ['morale-side', 'morale-unknown-share'],
    forecast: false,
  },
  {
    id: 'forces-morale-side-line',
    page: 'FORCES',
    kind: 'LINE',
    title: 'МПС группировки',
    unit: '%',
    source: 'HISTORY',
    indicatorIds: ['morale-side'],
    forecast: true,
  },
  {
    id: 'fire-salvos-line',
    page: 'FIRE_SUPPLY',
    kind: 'LINE',
    title: 'Осталось залпов',
    unit: 'залп',
    source: 'HISTORY',
    indicatorIds: ['fire.ammoSalvos'],
    forecast: true,
  },
  {
    id: 'fire-battery-gauge',
    page: 'FIRE_SUPPLY',
    kind: 'GAUGE',
    title: 'Артиллерийские системы в строю',
    unit: 'ед.',
    source: 'HISTORY',
    indicatorIds: ['equipment.arty'],
    forecast: false,
  },
  {
    id: 'fire-fuel-line',
    page: 'FIRE_SUPPLY',
    kind: 'LINE',
    title: 'Запас хода',
    unit: 'км',
    source: 'HISTORY',
    indicatorIds: ['supply.fuelMinKm'],
    forecast: true,
  },
  {
    id: 'fire-convoy-area',
    page: 'FIRE_SUPPLY',
    kind: 'AREA',
    title: 'Пропускная способность маршрутов подвоза',
    unit: 'рейс',
    source: 'HISTORY',
    indicatorIds: ['supply.convoys'],
    forecast: false,
  },
  {
    id: 'fire-evac-stacked',
    page: 'FIRE_SUPPLY',
    kind: 'STACKED_BAR',
    title: 'Раненые на этапах эвакуации',
    unit: 'чел.',
    source: 'HISTORY',
    indicatorIds: ['medical.casualties', 'medical.evac_hours', 'medical.beds_available'],
    forecast: false,
  },
  {
    id: 'fire-engineering-bar',
    page: 'FIRE_SUPPLY',
    kind: 'BAR',
    title: 'Закрытые маршруты, переправы выведены из строя, известные минные поля',
    unit: 'ед.',
    source: 'HISTORY',
    indicatorIds: ['routes-closed', 'crossings-lost', 'mines-known'],
    forecast: false,
  },
  {
    id: 'sky-density-area',
    page: 'SKY_COMMS',
    kind: 'AREA',
    title: 'Плотность беспилотников / обнаружения своих сил',
    unit: '',
    source: 'HISTORY',
    indicatorIds: ['sky-density-over-own', 'detections-own'],
    forecast: false,
  },
  {
    id: 'sky-drones-lost-line',
    page: 'SKY_COMMS',
    kind: 'LINE',
    title: 'Потерянные свои аппараты',
    unit: 'ед.',
    source: 'HISTORY',
    indicatorIds: ['drones-lost'],
    forecast: false,
  },
  {
    id: 'sky-ad-gauge',
    page: 'SKY_COMMS',
    kind: 'GAUGE',
    title: 'Готовность ПВО',
    unit: '%',
    source: 'HISTORY',
    indicatorIds: ['ad-readiness'],
    forecast: false,
  },
  {
    id: 'sky-ad-stacked',
    page: 'SKY_COMMS',
    kind: 'STACKED_BAR',
    title: 'ПВО: сбитые / пропущенные',
    unit: 'ед.',
    source: 'HISTORY',
    indicatorIds: ['ad-intercepted', 'ad-leaked'],
    forecast: false,
  },
  {
    id: 'sky-comms-line',
    page: 'SKY_COMMS',
    kind: 'LINE',
    title: 'Связь с подразделениями',
    unit: '%',
    source: 'HISTORY',
    indicatorIds: ['comms.connectedShare'],
    forecast: true,
  },
  {
    id: 'sky-comms-heat',
    page: 'SKY_COMMS',
    kind: 'HEAT_MATRIX',
    title: 'Направления × состояние связи',
    unit: 'ед.',
    source: 'UNITS',
    indicatorIds: ['comms.connectedShare', 'comms.lostUnits'],
    forecast: false,
  },
  {
    id: 'intel-contact-age',
    page: 'INTEL_WEATHER',
    kind: 'BAR',
    title: 'Возраст сведений о противнике',
    unit: 'контактов',
    source: 'CONTACTS',
    indicatorIds: ['intel.contactAgeMin', 'intel.contactCount'],
    forecast: false,
  },
  {
    id: 'intel-contact-confidence',
    page: 'INTEL_WEATHER',
    kind: 'BAR',
    title: 'Достоверность контактов',
    unit: 'контактов',
    source: 'CONTACTS',
    indicatorIds: ['intel.contactConfidence'],
    forecast: false,
  },
  {
    id: 'intel-enemy-area',
    page: 'INTEL_WEATHER',
    kind: 'AREA',
    title: 'Обнаруженные силы противника',
    unit: 'ед.',
    source: 'HISTORY',
    indicatorIds: ['enemy.forces_estimated'],
    forecast: false,
  },
  {
    id: 'intel-pressure-line',
    page: 'INTEL_WEATHER',
    kind: 'LINE',
    title: 'Давление на участках',
    unit: '%',
    source: 'HISTORY',
    indicatorIds: ['enemy.counterattack_risk'],
    forecast: false,
  },
  {
    id: 'intel-visibility-gauge',
    page: 'INTEL_WEATHER',
    kind: 'GAUGE',
    title: 'Видимость',
    unit: 'км',
    source: 'HISTORY',
    indicatorIds: ['terrain.visibility'],
    forecast: false,
  },
  {
    id: 'intel-weather-spark',
    page: 'INTEL_WEATHER',
    kind: 'SPARKLINE_TABLE',
    title: 'Погода и местность',
    unit: '',
    source: 'HISTORY',
    indicatorIds: [
      'flooded-area-km2',
      'exclusion-area-km2',
      'contaminated-area-km2',
      'terrain.visibility',
      'terrain.mobility',
      'terrain.weather_hold',
    ],
    forecast: false,
  },
  {
    id: 'plan-objectives-band',
    page: 'PLAN_STAFF',
    kind: 'PLAN_FACT',
    title: 'Выполнение задач по рубежам',
    unit: '%',
    source: 'HISTORY',
    indicatorIds: ['tempo.plan_percent'],
    forecast: true,
  },
  {
    id: 'plan-convoy-tempo',
    page: 'PLAN_STAFF',
    kind: 'PLAN_FACT',
    title: 'Темп колонн',
    unit: 'км/ч',
    source: 'HISTORY',
    indicatorIds: ['tempo.advance_kmh'],
    forecast: true,
  },
  {
    id: 'plan-strength-fact',
    page: 'PLAN_STAFF',
    kind: 'PLAN_FACT',
    title: 'В строю против плана',
    unit: 'чел.',
    source: 'HISTORY',
    indicatorIds: ['personnel.strength'],
    forecast: true,
  },
  {
    id: 'plan-deviation-heat',
    page: 'PLAN_STAFF',
    kind: 'HEAT_MATRIX',
    title: 'Отклонение от плана',
    unit: '%',
    source: 'HISTORY',
    indicatorIds: ['personnel.strength', 'equipment.ready', 'tempo.plan_percent'],
    forecast: false,
  },
  {
    id: 'plan-staff-spark',
    page: 'PLAN_STAFF',
    kind: 'SPARKLINE_TABLE',
    title: 'Нагрузка штаба',
    unit: '',
    source: 'HISTORY',
    indicatorIds: ['staff.decisions_pending', 'staff.tasks_active', 'staff.briefings'],
    forecast: false,
  },
  {
    id: 'plan-objectives-directions',
    page: 'PLAN_STAFF',
    kind: 'STACKED_BAR',
    title: 'Задачи по направлениям',
    unit: 'ед.',
    source: 'OBJECTIVES',
    indicatorIds: ['tempo.plan_percent'],
    forecast: false,
  },
];