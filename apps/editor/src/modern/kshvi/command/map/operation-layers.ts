export type OperationLayerId =
  | 'OWN_FORCES'
  | 'INTENT'
  | 'OBJECTIVES'
  | 'ORDERS'
  | 'ENEMY'
  | 'SKY'
  | 'AIR_DEFENSE'
  | 'EW'
  | 'MINES'
  | 'STRIKES'
  | 'SATELLITE'
  | 'FLOOD'
  | 'EXCLUSION'
  | 'INFRASTRUCTURE'
  | 'SUPPLY'
  | 'COMMS'
  | 'WEATHER';

export const OPERATION_LAYERS: readonly Readonly<{
  id: OperationLayerId;
  label: string;
  group: 'FORCES' | 'SKY' | 'GROUND' | 'ENVIRONMENT';
}>[] = [
  { id: 'OWN_FORCES', label: 'Свои силы', group: 'FORCES' },
  { id: 'INTENT', label: 'Знаки замысла (лист)', group: 'FORCES' },
  { id: 'OBJECTIVES', label: 'Задачи и рубежи', group: 'FORCES' },
  { id: 'ORDERS', label: 'Приказы', group: 'FORCES' },
  { id: 'ENEMY', label: 'Противник по сведениям', group: 'FORCES' },
  { id: 'SUPPLY', label: 'Подвоз', group: 'FORCES' },
  { id: 'COMMS', label: 'Связь', group: 'FORCES' },
  { id: 'SKY', label: 'Плотность неба', group: 'SKY' },
  { id: 'AIR_DEFENSE', label: 'Прикрытие ПВО', group: 'SKY' },
  { id: 'EW', label: 'РЭБ', group: 'SKY' },
  { id: 'SATELLITE', label: 'Пролёты спутников', group: 'SKY' },
  { id: 'MINES', label: 'Минные поля', group: 'GROUND' },
  { id: 'STRIKES', label: 'Удары', group: 'GROUND' },
  { id: 'FLOOD', label: 'Затопление', group: 'GROUND' },
  { id: 'EXCLUSION', label: 'Зона запрета', group: 'GROUND' },
  { id: 'INFRASTRUCTURE', label: 'Разрушенные узлы', group: 'GROUND' },
  { id: 'WEATHER', label: 'Погода', group: 'ENVIRONMENT' },
];

export type LayerVisibility = Readonly<Record<OperationLayerId, boolean>>;

export const LAYER_GROUP_LABELS: Readonly<Record<(typeof OPERATION_LAYERS)[number]['group'], string>> = {
  FORCES: 'Войска и приказы',
  SKY: 'Небо и эфир',
  GROUND: 'Местность',
  ENVIRONMENT: 'Погода',
};

/** Слои, закрывающие карту заливкой: по умолчанию выключены, чтобы войска и приказы читались. */
export const DEFAULT_HIDDEN_LAYERS: ReadonlySet<OperationLayerId> = new Set([
  'SKY', 'AIR_DEFENSE', 'EW', 'SATELLITE', 'WEATHER',
]);

export function defaultVisibility(): LayerVisibility {
  return Object.fromEntries(
    OPERATION_LAYERS.map(layer => [layer.id, !DEFAULT_HIDDEN_LAYERS.has(layer.id)]),
  ) as LayerVisibility;
}

export type LayerCounts = Readonly<Partial<Record<OperationLayerId, number>>>;

export function toggleLayer(visibility: LayerVisibility, id: OperationLayerId): LayerVisibility {
  return { ...visibility, [id]: !visibility[id] };
}

export function visibleLayerIds(visibility: LayerVisibility): ReadonlySet<OperationLayerId> {
  const out = new Set<OperationLayerId>();
  for (const layer of OPERATION_LAYERS) {
    if (visibility[layer.id]) out.add(layer.id);
  }
  return out;
}