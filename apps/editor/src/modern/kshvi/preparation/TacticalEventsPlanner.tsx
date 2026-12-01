import { useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { addInitialMapMarker, type InitialSituationMap, type MapMarker, type MapSymbolUse, type Position } from '../../../../../../packages/kshvi/src/scenario/initial-map';
import { DateTimeField } from '../../DateTimeField';
import { defaultMapReferenceZoom, markerDisplayTitle } from './map-forces-sync';
import { isStaffMapBannerId } from './staff-map-banners';

export type TacticalIncidentKind =
  | 'ARTILLERY_STRIKE'
  | 'MINING'
  | 'DRONE_SWARM'
  | 'BRIDGE_DEMOLITION'
  | 'MISSILE_STRIKE'
  | 'EW_JAMMING'
  | 'SABOTAGE_AMBUSH'
  | 'SMOKE_CBRN';

type TacticalIncidentPreset = Readonly<{
  kind: TacticalIncidentKind;
  badge: string;
  title: string;
  defaultEffect: string;
  severity: 'Лёгкая' | 'Средняя' | 'Тяжёлая';
  blocksRoute?: boolean;
  /** Знак из библиотеки условных знаков, которым вводная наносится на карту. */
  sign: TacticalIncidentSign;
}>;

type TacticalIncidentSign = Readonly<{
  id: string;
  sourceDocument: string;
  sourcePage: number;
  /** Надписи образца: одна получает время и дату вводной, остальные убираются. */
  inscriptionIds: readonly string[];
  /** Надпись под время и дату; по умолчанию первая. */
  stampId?: string;
}>;

export const TACTICAL_INCIDENT_PRESETS: readonly TacticalIncidentPreset[] = [
  {
    kind: 'ARTILLERY_STRIKE',
    badge: 'Огневой налёт',
    title: 'Артобстрел района сосредоточения (152-мм / РСЗО)',
    defaultEffect: 'Потери до 5–8% техники, укрытие личного состава, задержка выдвижения на 45 мин',
    severity: 'Средняя',
    sign: { id: 'source-110-1', sourceDocument: '04 СВ.doc', sourcePage: 3, inscriptionIds: ['inscription-1'] },
  },
  {
    kind: 'MINING',
    badge: 'Инженерные заграждения',
    title: 'Дистанционное минирование участка маршрута',
    defaultEffect: 'Участок перекрыт ПТМ; требуется инженерная разведка и проделывание прохода (УР-77 / ИМР)',
    severity: 'Средняя',
    blocksRoute: true,
    sign: { id: 'source-302-1', sourceDocument: '0906Инженер. обесп..doc', sourcePage: 2, inscriptionIds: ['inscription-1'] },
  },
  {
    kind: 'DRONE_SWARM',
    badge: 'Воздушное воздействие',
    title: 'Массированный налёт ударных и FPV-дронов',
    defaultEffect: 'Угроза колоннам и открытым стоянкам техники; перевод расчётов ПВО и постов ВН в готовность № 1',
    severity: 'Средняя',
    sign: { id: 'source-133-5', sourceDocument: '05 ВВС.doc', sourcePage: 1, inscriptionIds: [] },
  },
  {
    kind: 'BRIDGE_DEMOLITION',
    badge: 'Разрушение переправы',
    title: 'Подрыв моста / вывод переправы из строя',
    defaultEffect: 'Основной мост разрушен; перенаправление колонн снабжения в обход или наведение ПП-2005',
    severity: 'Тяжёлая',
    blocksRoute: true,
    sign: { id: 'source-294-1', sourceDocument: '0906Инженер. обесп..doc', sourcePage: 2, inscriptionIds: [] },
  },
  {
    kind: 'MISSILE_STRIKE',
    badge: 'Высокоточный удар',
    title: 'Ракетный удар по пункту управления / полевому складу',
    defaultEffect: 'Нарушение работы основного КП или потеря до 25% запасов ГСМ; переход на запасной КП',
    severity: 'Тяжёлая',
    sign: { id: 'source-105-1', sourceDocument: '04 СВ.doc', sourcePage: 3, inscriptionIds: ['inscription-1', 'inscription-2', 'inscription-3', 'inscription-4'], stampId: 'inscription-2' },
  },
  {
    kind: 'EW_JAMMING',
    badge: 'Радиоэлектронная борьба',
    title: 'Подавление радиосвязи УКВ и спутниковой навигации',
    defaultEffect: 'Потеря открытых радиосетей и ГНСС в полосе бригады на 1,5 ч; переход на резервные частоты и проводную связь',
    severity: 'Средняя',
    sign: { id: 'source-230-1', sourceDocument: '0903 РЭБ.doc', sourcePage: 1, inscriptionIds: ['inscription-1'] },
  },
  {
    kind: 'SABOTAGE_AMBUSH',
    badge: 'Диверсионные действия',
    title: 'Выход ДРГ и огневая засада на пути подвоза',
    defaultEffect: 'Остановка тыловой колонны, бой охранения, запрос резерва для зачистки участка',
    severity: 'Средняя',
    sign: { id: 'source-190-2', sourceDocument: '0901Разведка.doc', sourcePage: 1, inscriptionIds: ['inscription-1', 'inscription-2'], stampId: 'inscription-2' },
  },
  {
    kind: 'SMOKE_CBRN',
    badge: 'РХБ обстановка',
    title: 'Участок задымления / аэрозольного и химического заражения',
    defaultEffect: 'Снижение скорости движения на 40%, действия личного состава в средствах защиты',
    severity: 'Лёгкая',
    sign: { id: 'source-338-1', sourceDocument: '0907РХБЗ.doc', sourcePage: 2, inscriptionIds: ['inscription-1', 'inscription-2', 'inscription-3'], stampId: 'inscription-2' },
  },
];

const SOURCE_PREFIX = 'tactical-event:';
const SIGN_VERSION = '3.0.0';
const SIGN_SCALE = 0.5;

/** Время и дата вводной в принятой на картах записи: «06.00 03.09». */
export function tacticalIncidentStamp(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const date = new Date(ts);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(date.getUTCHours())}.${two(date.getUTCMinutes())} ${two(date.getUTCDate())}.${two(date.getUTCMonth() + 1)}`;
}

/** Знак вводной на карте: свой для каждого вида воздействия, из библиотеки условных знаков. */
export function tacticalIncidentSymbol(kind: TacticalIncidentKind, input: Readonly<{
  sideId: string;
  referenceZoom: number;
  triggerAt: string;
  title: string;
  targetLabel: string;
  severity: string;
  blockedRouteId?: string;
}>): MapSymbolUse {
  const preset = TACTICAL_INCIDENT_PRESETS.find(item => item.kind === kind) ?? TACTICAL_INCIDENT_PRESETS[0]!;
  const stamp = tacticalIncidentStamp(input.triggerAt);
  return {
    id: preset.sign.id,
    version: SIGN_VERSION,
    sideId: input.sideId,
    status: 'APPROVED',
    sourceDocument: preset.sign.sourceDocument,
    sourcePage: preset.sign.sourcePage,
    referenceZoom: input.referenceZoom,
    scale: SIGN_SCALE,
    labels: {
      ...Object.fromEntries(preset.sign.inscriptionIds.map(id => [id, id === (preset.sign.stampId ?? preset.sign.inscriptionIds[0]) ? stamp : ''])),
      title: input.title.slice(0, 60),
      target: input.targetLabel.slice(0, 60),
      severity: input.severity,
      ...(input.blockedRouteId ? { blockedRouteId: input.blockedRouteId } : {}),
    },
  };
}

type TargetOption = Readonly<{
  id: string;
  label: string;
  isRoute: boolean;
  point: Position | null;
  sideId: string | null;
}>;

function extractPoint(marker: MapMarker): Position | null {
  if (!marker.geometry) return null;
  if (marker.geometry.type === 'Point') return marker.geometry.coordinates;
  if (marker.geometry.type === 'LineString') {
    const mid = marker.geometry.coordinates[Math.floor(marker.geometry.coordinates.length / 2)];
    return mid ?? null;
  }
  const ring = marker.geometry.coordinates[0];
  if (!ring?.length) return null;
  const lon = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const lat = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  return [Number(lon.toFixed(5)), Number(lat.toFixed(5))];
}

function collectTargetOptions(draft: PreparationDraft): readonly TargetOption[] {
  const options: TargetOption[] = [];
  for (const marker of draft.initialMap?.markers ?? []) {
    if (marker.sourceId.startsWith(SOURCE_PREFIX) || isStaffMapBannerId(marker.symbol.id) || !marker.geometry) continue;
    const isRoute = marker.kind === 'ROUTE' || marker.kind === 'CROSSING';
    const prefix = isRoute ? 'Маршрут / переправа' : marker.kind === 'AREA' ? 'Район' : marker.kind === 'COMMAND_POST' ? 'Пункт управления' : 'Объект карты';
    options.push({
      id: `marker:${marker.id}`,
      label: `${prefix}: ${markerDisplayTitle(draft, marker.id)}`,
      isRoute,
      point: extractPoint(marker),
      sideId: marker.sideId ?? null,
    });
  }
  for (const force of draft.forces) {
    const geo = force.position.geometry.status === 'KNOWN' ? force.position.geometry.value as { type?: string; coordinates?: unknown } : null;
    const point: Position | null = geo?.type === 'Point' && Array.isArray(geo.coordinates) && geo.coordinates.length === 2
      ? [Number(geo.coordinates[0]), Number(geo.coordinates[1])]
      : null;
    options.push({
      id: `force:${force.id}`,
      label: `Подразделение: ${force.identity.type}`,
      isRoute: false,
      point,
      sideId: force.identity.sideId ?? null,
    });
  }
  return options;
}

function formatUtc(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return `${new Date(ts).toLocaleString('ru-RU', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })} UTC`;
}

export function TacticalEventsPlanner({
  draft,
  onDraftChange,
}: {
  draft: PreparationDraft;
  onDraftChange?(draft: PreparationDraft): void;
}) {
  const targets = collectTargetOptions(draft);
  const firstPreset = TACTICAL_INCIDENT_PRESETS[0]!;
  const [selectedKind, setSelectedKind] = useState<TacticalIncidentKind>(firstPreset.kind);
  const [title, setTitle] = useState(firstPreset.title);
  const [severity, setSeverity] = useState<'Лёгкая' | 'Средняя' | 'Тяжёлая'>(firstPreset.severity);
  const [effect, setEffect] = useState(firstPreset.defaultEffect);
  const [targetId, setTargetId] = useState(targets[0]?.id ?? '');
  const [triggerAt, setTriggerAt] = useState(() => new Date(Date.parse(draft.updatedAt) + 2 * 3600000).toISOString());
  const [blockRoute, setBlockRoute] = useState(false);
  const sides = draft.sides ?? draft.initialMap?.sides ?? [];
  const [actorSideChoice, setActorSideChoice] = useState('');
  const [localIncidents, setLocalIncidents] = useState<readonly Readonly<{
    id: string;
    kind: TacticalIncidentKind;
    title: string;
    targetLabel: string;
    triggerAt: string;
    severity: string;
    effect: string;
  }>[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const mapIncidents = (draft.initialMap?.markers ?? [])
    .filter(marker => marker.sourceId.startsWith(SOURCE_PREFIX))
    .map(marker => {
      const kind = marker.sourceId.slice(SOURCE_PREFIX.length) as TacticalIncidentKind;
      const preset = TACTICAL_INCIDENT_PRESETS.find(item => item.kind === kind);
      return {
        id: marker.id,
        kind,
        badge: preset?.badge ?? 'Тактическая вводная',
        title: marker.name || marker.symbol.labels?.title || preset?.title || 'Вводная',
        targetLabel: marker.symbol.labels?.target || 'По замыслу руководителя',
        triggerAt: marker.validFrom,
        severity: marker.symbol.labels?.severity || 'Средняя',
        effect: marker.uncertainty.note || '',
      };
    });

  const plannedList = draft.initialMap
    ? mapIncidents
    : localIncidents.map(item => ({
      ...item,
      badge: TACTICAL_INCIDENT_PRESETS.find(p => p.kind === item.kind)?.badge ?? 'Тактическая вводная',
    }));

  const activeTarget = targets.find(item => item.id === targetId);
  // Воздействие наносит противник цели; руководитель может выбрать сторону сам.
  const opponentOfTarget = sides.find(side => activeTarget?.sideId && side.id !== activeTarget.sideId)?.id;
  const actorSideId = actorSideChoice || opponentOfTarget || sides[0]?.id || 'red';

  function choosePreset(preset: TacticalIncidentPreset) {
    setSelectedKind(preset.kind);
    setTitle(preset.title);
    setSeverity(preset.severity);
    setEffect(preset.defaultEffect);
    setBlockRoute(Boolean(preset.blocksRoute));
    if (preset.blocksRoute) {
      const routeOpt = targets.find(item => item.isRoute);
      if (routeOpt) setTargetId(routeOpt.id);
    }
    setError('');
    setNotice('');
  }

  function addIncident() {
    if (!title.trim()) {
      setError('Введите название тактической вводной');
      return;
    }
    setError('');
    const chosenTarget = targets.find(item => item.id === targetId);
    const targetLabel = chosenTarget?.label ?? 'Общий район учения';

    if (!draft.initialMap || !onDraftChange) {
      setLocalIncidents(prev => [...prev, {
        id: crypto.randomUUID(),
        kind: selectedKind,
        title: title.trim(),
        targetLabel,
        triggerAt,
        severity,
        effect: effect.trim(),
      }]);
      setNotice('Вводная добавлена в оперативный список.');
      return;
    }

    const map = draft.initialMap;
    const [w, s, e, n] = map.bounds;
    const fallbackPoint: Position = [
      Number(((w + e) / 2).toFixed(5)),
      Number(((s + n) / 2).toFixed(5)),
    ];
    const coords = chosenTarget?.point ?? fallbackPoint;
    const sideId = actorSideId;
    const linkedMarkerId = targetId.startsWith('marker:') ? targetId.slice('marker:'.length) : undefined;
    const linkedForceId = targetId.startsWith('force:') ? targetId.slice('force:'.length) : undefined;

    const marker: MapMarker = {
      id: crypto.randomUUID(),
      revision: 1,
      kind: selectedKind === 'MINING' || selectedKind === 'BRIDGE_DEMOLITION' ? 'OBSTACLE' : 'TASK',
      name: title.trim(),
      layerId: 'EVENTS',
      truth: 'TRUTH',
      geometry: { type: 'Point', coordinates: coords },
      sourceId: `${SOURCE_PREFIX}${selectedKind}`,
      authorId: 'director',
      eventId: `incident:${selectedKind.toLowerCase()}`,
      validFrom: triggerAt || map.initialOperationalAt,
      validUntil: '',
      state: 'PLANNED',
      confidence: 1,
      uncertainty: { radiusM: null, note: effect.trim() },
      visibility: { staffOnly: true },
      links: {
        ...(linkedForceId ? { forceId: linkedForceId } : {}),
        ...(linkedMarkerId ? { linkedMarkerIds: [linkedMarkerId] } : {}),
      },
      sideId,
      symbol: tacticalIncidentSymbol(selectedKind, {
        sideId,
        referenceZoom: defaultMapReferenceZoom(map.bounds),
        triggerAt: triggerAt || map.initialOperationalAt,
        title: title.trim(),
        targetLabel,
        severity,
        ...(blockRoute && linkedMarkerId ? { blockedRouteId: linkedMarkerId } : {}),
      }),
      ...(blockRoute && linkedMarkerId ? { passable: false } : {}),
    };

    try {
      const nextMap: InitialSituationMap = addInitialMapMarker(map, marker, { draftSymbols: true });
      onDraftChange({ ...draft, initialMap: nextMap });
      setNotice(blockRoute && linkedMarkerId
        ? 'Тактическая вводная добавлена (с перекрытием маршрута в момент срабатывания). Нажмите «Сохранить черновик» внизу для фиксации.'
        : 'Тактическая вводная добавлена в план учения. Нажмите «Сохранить черновик» внизу для фиксации.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось добавить тактическую вводную');
    }
  }

  function removeIncident(incidentId: string) {
    if (!draft.initialMap || !onDraftChange) {
      setLocalIncidents(prev => prev.filter(item => item.id !== incidentId));
      return;
    }
    const nextMarkers = draft.initialMap.markers.filter(item => item.id !== incidentId);
    onDraftChange({
      ...draft,
      initialMap: { ...draft.initialMap, revision: draft.initialMap.revision + 1, markers: nextMarkers },
    });
    setNotice('Вводная удалена из плана.');
  }

  return (
    <section className="tactical-events-section" aria-label="Боевые воздействия и тактические вводные">
      <div className="forces-substep-header">
        <h2>Боевые воздействия и тактические вводные</h2>
        <p>Запланируйте конкретные эпизоды огневого поражения, минирования, налётов БПЛА, подрыва мостов и подавления связи по объектам вашего сценария.</p>
      </div>

      <div className="preset-picker-bar">
        <span className="preset-picker-title">Выберите типовое воздействие в один клик (заполнит карточку вводной):</span>
        <div className="preset-chip-list">
          {TACTICAL_INCIDENT_PRESETS.map(preset => (
            <button
              type="button"
              key={preset.kind}
              className="preset-chip"
              aria-pressed={selectedKind === preset.kind}
              onClick={() => choosePreset(preset)}
            >
              {preset.badge} · {preset.title.split('(')[0]!.trim()}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="tactical-incident-form">
        <legend>Карточка тактической вводной</legend>
        <div className="supply-request-grid">
          <label>Наименование вводной
            <input value={title} onChange={event => setTitle(event.target.value)} placeholder="Например: Огневой налёт по району сосредоточения" />
          </label>
          <label>Цель (район, маршрут, подразделение)
            <select value={targetId} onChange={event => setTargetId(event.target.value)}>
              {!targets.length && <option value="">Общий район учения (добавьте объекты на карту)</option>}
              {targets.map(target => <option key={target.id} value={target.id}>{target.label}</option>)}
            </select>
          </label>
          <DateTimeField
            id="tactical-incident-at"
            label="Время ввода эпизода, UTC"
            value={triggerAt.slice(0, 16)}
            onChange={value => setTriggerAt(value ? `${value}:00Z` : '')}
          />
          {sides.length > 1 && <label>Кто наносит воздействие
            <select value={actorSideId} onChange={event => setActorSideChoice(event.target.value)}>
              {sides.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
            </select>
          </label>}
          <label>Тяжесть последствий
            <select value={severity} onChange={event => setSeverity(event.target.value as 'Лёгкая' | 'Средняя' | 'Тяжёлая')}>
              <option value="Лёгкая">Лёгкая (локальная задержка)</option>
              <option value="Средняя">Средняя (требуется манёвр или резерв)</option>
              <option value="Тяжёлая">Тяжёлая (срыв графика / смена маршрута)</option>
            </select>
          </label>
        </div>
        <label>Оперативные последствия для штаба и расчётов
          <input value={effect} onChange={event => setEffect(event.target.value)} />
        </label>
        {activeTarget?.isRoute && (
          <div className="inspector-inline-checks">
            <label>
              <input type="checkbox" checked={blockRoute} onChange={event => setBlockRoute(event.target.checked)} />
              <span>Сделать выбранный маршрут / переправу непроходимыми (потребуется обход или разминирование в МТО)</span>
            </label>
          </div>
        )}
        <div className="inline-action-row">
          <button type="button" className="kshvi-primary" onClick={addIncident}>Добавить вводную в план</button>
        </div>
      </fieldset>

      {notice && <p role="status" className="kshvi-notice">{notice}</p>}
      {error && <p role="alert" className="kshvi-error">{error}</p>}

      <div className="formation-panel-card">
        <h3>План тактических вводных руководителя ({plannedList.length})</h3>
        {!plannedList.length && <p>Конкретные боевые вводные ещё не назначены. Выберите шаблон выше и нажмите «Добавить вводную в план».</p>}
        {!!plannedList.length && (
          <ul className="structured-item-list">
            {plannedList.map(item => (
              <li key={item.id}>
                <div>
                  <strong>[{item.badge} · {item.severity}] {item.title}</strong>
                  <div><small>{formatUtc(item.triggerAt)} · {item.targetLabel}</small></div>
                  {item.effect && <div><small>{item.effect}</small></div>}
                </div>
                <button type="button" className="kshvi-danger" onClick={() => removeIncident(item.id)}>Удалить</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
