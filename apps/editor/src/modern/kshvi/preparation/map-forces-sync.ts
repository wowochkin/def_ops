import { getSymbol, sanitizeSampleLabel, type SymbolDefinition } from '@def-ops/tactical-symbols';
import type { PreparationDraft, ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { equipmentHoldingFromRow, equipmentRowFromHolding } from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import type { FormationPlan } from '../../../../../../packages/kshvi/src/forces/formation';
import type { SupplyPlan } from '../../../../../../packages/kshvi/src/logistics/supply-request';
import type { JsonValue } from '../../../../../../packages/kshvi/src/model/types';
import type { InitialSituationMap, MapMarker, MapMarkerKind } from '../../../../../../packages/kshvi/src/scenario/initial-map';
import type { MapLayerId } from '../../../../../../packages/kshvi/src/scenario/initial-map-layers';
import { newEquipmentRow } from './equipment-type-options';
import { createScenarioForce, initialMoralePsych } from './force-operations';
import type { ForceLevel } from './force-presets';
import { emptyFormationPlan } from './formation-operations';
import { emptySupplyPlan } from './logistics-operations';
import { applyMoralePreset } from './morale-presets';
import { findStaffBannerSymbol, isStaffBannerSymbolId } from './staff-map-banners';

export type MapSymbolClassification = Readonly<{
  markerKind: MapMarkerKind;
  layerId: MapLayerId;
  createsForce: boolean;
  service: string;
  level: ForceLevel | 'UNIT';
  createsEquipment: boolean;
  equipmentTitle: string;
  movementClass: 'TRACKED' | 'WHEELED' | 'UNKNOWN';
  formationRole: 'ECHELON' | 'RESERVE' | 'CONTROL_POST' | 'ROUTE' | 'AREA_ONLY' | null;
  logisticsRole: 'SUPPLY_NODE' | 'TRANSPORT' | 'SUPPLY_ROUTE' | null;
}>;

const AUTO_SOURCE_PREFIX = 'initial-map:';
const AUTO_FORCE_PREFIX = 'map-force-';
const AUTO_EQ_PREFIX = 'map-eq-';
const AUTO_ECHELON_PREFIX = 'map-echelon-';
const AUTO_RESERVE_PREFIX = 'map-reserve-';
const AUTO_CP_PREFIX = 'map-cp-';
const AUTO_NODE_PREFIX = 'map-node-';
const AUTO_TRANSPORT_PREFIX = 'map-tr-';

function inferOrganizationalLevel(text: string, inscriptions: string): ForceLevel | 'UNIT' {
  const combined = `${inscriptions} ${text}`.toLowerCase();
  if (/(?:^|[^а-яёa-z0-9])(\d+\s*)?(мсд|тд|вдд|ад|пд|дивизи)/.test(combined)) return 'DIVISION';
  if (/(?:^|[^а-яёa-z0-9])(\d+\s*)?(мсбр|тбр|вдбр|абр|обр|бригад)/.test(combined)) return 'BRIGADE';
  if (/(?:^|[^а-яёa-z0-9])(\d+\s*)?(мсп|тп|пдп|ап|зрп|полк)/.test(combined)) return 'REGIMENT';
  if (/(?:^|[^а-яёa-z0-9])(\d+\s*)?(мсб|тб|пдб|адн|здн|орб|оисб|омедб|батальон|дивизион|отряд)/.test(combined)) return 'BATTALION';
  if (/(?:^|[^а-яёa-z0-9])(\d+\s*)?(мср|тр|минбатр|батр|рота|рот[ые]|батаре)/.test(combined)) return 'COMPANY';
  if (/(?:^|[^а-яёa-z0-9])(взвод|взв)(?=$|[^а-яёa-z0-9])/.test(combined)) return 'PLATOON';
  if (/(?:^|[^а-яёa-z0-9])(отделение|расчет|расчёт|экипаж)(?=$|[^а-яёa-z0-9])/.test(combined)) return 'SQUAD';
  return 'UNIT';
}

function inferService(forceType: string, text: string): string {
  const low = text.toLowerCase();
  if (/медицинск|госпитал|санитарн|омедб|медпункт|эпидем/.test(low)) return 'MEDICAL';
  if (forceType === 'LOGISTICS_SUPPORT' || forceType === 'TECHNICAL_SUPPORT' || /(?:^|[^а-яёa-z0-9])тыл|склад|снабжен|горюч|ремонт|восстановит|продовольств|вещев|заправочн/.test(low)) {
    return 'LOGISTICS';
  }
  if (forceType === 'SIGNALS' || /узлы связи|станци.*связи|(?:^|[^а-яёa-z0-9])связи/.test(low)) return 'SIGNAL';
  if (forceType === 'RECONNAISSANCE' || /разведывательн|радиопеленгатор/.test(low)) return 'RECONNAISSANCE';
  if (forceType === 'ENGINEER_SUPPORT' || /инженерн|понтонн|разгражден|переправ/.test(low)) return 'ENGINEERS';
  if (/зенитн|пво|зрв|зрк/.test(low)) return 'AIR_DEFENSE';
  if (forceType === 'STRATEGIC_MISSILE_FORCES' || /артиллер|гаубиц|пушк|миномет|реактивн|ракетн|противотанков|птрк/.test(low)) return 'ARTILLERY';
  if (/танков|(?:^|[^а-яёa-z0-9])(танк|тд|тбр|тп|тб)(?=$|[^а-яёa-z0-9])/.test(low)) return 'ARMOR';
  return 'COMBINED_ARMS';
}

const FORCE_BEARING_BOUNDARY_IDS = new Set([
  'source-37-1', 'source-39-1', 'source-39-2', 'source-40-1', 'source-40-2',
  'source-41-1', 'source-55-1', 'source-62-1',
]);

export function classifyMapSymbol(
  symbol: Pick<SymbolDefinition, 'id' | 'name' | 'purpose' | 'forceType' | 'inscriptions'>,
  drawKind: 'POINT' | 'LINE' | 'AREA',
): MapSymbolClassification {
  if (isStaffBannerSymbolId(symbol.id)) {
    return {
      markerKind: 'TASK',
      layerId: 'REFERENCE',
      createsForce: false,
      service: 'COMBINED_ARMS',
      level: 'UNIT',
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: null,
      logisticsRole: null,
    };
  }
  const name = symbol.name?.trim() ?? '';
  const text = name || (symbol.purpose ?? '');
  const low = text.toLowerCase();
  const insc = (symbol.inscriptions ?? []).map(item => item.text.trim()).filter(Boolean).join(' ');
  const service = inferService(symbol.forceType, text);
  const level = inferOrganizationalLevel(text, insc);

  // 1. Военно-автомобильные дороги, пути подвоза и эвакуации, ж/д и воздушные маршруты перевозок
  if (drawKind === 'LINE' && (/военно-автомобильн|пути подвоза|пути эвакуации|автомобильн.*дорог|железн.*дорог|перевозки войск|маршрут.*движения|маршруты\s*[—-]|трубопровод/.test(low))) {
    const isTransport = /перевозки войск/.test(low);
    return {
      markerKind: 'ROUTE',
      layerId: 'RESOURCES',
      createsForce: false,
      service: 'LOGISTICS',
      level: 'UNIT',
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: 'ROUTE',
      logisticsRole: isTransport ? 'TRANSPORT' : 'SUPPLY_ROUTE',
    };
  }

  // 2. Походные колонны соединений, частей, подразделений
  if (drawKind === 'LINE' && (/походн.*колонн|колонн.*соединен|подвижный отряд загражден/.test(low) || symbol.forceType === 'MOVEMENT')) {
    const isLogistics = service === 'LOGISTICS';
    return {
      markerKind: 'COLUMN',
      layerId: isLogistics ? 'RESOURCES' : 'TRUE_FORCES',
      createsForce: true,
      service,
      level,
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'WHEELED',
      formationRole: null,
      logisticsRole: isLogistics ? 'TRANSPORT' : null,
    };
  }

  // 3. Переправы и мосты
  if (/переправ|мост.*грузоподъемн|наплавной мост|(?:^|[^а-яёa-z0-9])брод(?=$|[^а-яёa-z0-9])|паром/.test(low) && !/штаб|батальон|рота|полк|бригад/.test(low)) {
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : drawKind === 'LINE' ? 'ROUTE' : 'CROSSING',
      layerId: 'RESOURCES',
      createsForce: false,
      service: 'ENGINEERS',
      level: 'UNIT',
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: drawKind === 'LINE' ? 'ROUTE' : null,
      logisticsRole: drawKind === 'LINE' ? 'SUPPLY_ROUTE' : null,
    };
  }

  // 4. Заграждения, минные поля, разрушения, заражение, пожары, затопление (не подразделения!)
  if (
    /загражден|минн.*пол|группа мин|фугас|разрушен|завал|проволочн|надолб|(?:^|[^а-яёa-z0-9])ров(?=$|[^а-яёa-z0-9])|эскарп|контрэскарп|засека|зона пожара|прогнозируемые зоны.*заражен|район.*воздействи.*химическ|зараженн.*биологическ|авари.*ябп|затоплен|применение противником/.test(low)
    && !/отряд|рота|батальон|бригад|полк|команда/.test(low)
  ) {
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : 'OBSTACLE',
      layerId: symbol.forceType === 'CBRN_PROTECTION' ? 'CBRN' : 'EVENTS',
      createsForce: false,
      service,
      level: 'UNIT',
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: drawKind === 'AREA' ? 'AREA_ONLY' : null,
      logisticsRole: null,
    };
  }

  // 5. Пункты управления и штабы
  if (symbol.forceType === 'COMMAND_POSTS' || (/пункт управления|командный пункт|командно-наблюдательн|^штаб(?=$|[^а-яёa-z0-9])/.test(low) && drawKind !== 'LINE')) {
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : 'COMMAND_POST',
      layerId: 'TRUE_FORCES',
      createsForce: true,
      service,
      level,
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: 'CONTROL_POST',
      logisticsRole: null,
    };
  }

  // 6. Медицинские учреждения, этапы эвакуации, госпитали, медпункты
  if (service === 'MEDICAL') {
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : 'MEDICAL',
      layerId: 'RESOURCES',
      createsForce: true,
      service: 'MEDICAL',
      level,
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: drawKind === 'AREA' ? 'AREA_ONLY' : null,
      logisticsRole: 'SUPPLY_NODE',
    };
  }

  // 7. Ремонтно-восстановительные части, базы, заводы и СППМ
  if (symbol.forceType === 'TECHNICAL_SUPPORT' || /ремонтн|восстановительн|сппм|технического обслуживания|сборный пункт поврежденных/.test(low)) {
    const isEquip = drawKind === 'POINT' && /мастерская на автомобиле|тягач|машина технической помощи|эвакуационн.*тягач/.test(low);
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : 'REPAIR',
      layerId: 'RESOURCES',
      createsForce: true,
      service: 'LOGISTICS',
      level: isEquip ? 'SQUAD' : level,
      createsEquipment: isEquip,
      equipmentTitle: isEquip ? name : '',
      movementClass: isEquip ? 'WHEELED' : 'UNKNOWN',
      formationRole: drawKind === 'AREA' ? 'AREA_ONLY' : null,
      logisticsRole: 'SUPPLY_NODE',
    };
  }

  // 8. Органы тыла, склады, базы снабжения, заправочные пункты, автотранспорт подвоза
  if (symbol.forceType === 'LOGISTICS_SUPPORT' || /(?:^|[^а-яёa-z0-9])склад(?=$|[^а-яёa-z0-9])|база.*горючего|база снабжения|материального обеспечения|заправочн.*пункт|хлебозавод|комбинат роскомрезерва/.test(low)) {
    const isTransport = /автомобильн.*рота|автомобильн.*батальон|автомобильн.*бригад|автоколонн|подвоз/.test(low);
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : 'LOGISTICS',
      layerId: 'RESOURCES',
      createsForce: true,
      service: 'LOGISTICS',
      level,
      createsEquipment: isTransport,
      equipmentTitle: isTransport ? name : '',
      movementClass: isTransport ? 'WHEELED' : 'UNKNOWN',
      formationRole: drawKind === 'AREA' ? 'AREA_ONLY' : null,
      logisticsRole: isTransport ? 'TRANSPORT' : 'SUPPLY_NODE',
    };
  }

  // 9. Связь: линии связи vs узлы/станции/части связи
  if (symbol.forceType === 'SIGNALS') {
    if (drawKind === 'LINE') {
      return {
        markerKind: 'BOUNDARY',
        layerId: 'COMMUNICATIONS',
        createsForce: false,
        service: 'SIGNAL',
        level: 'UNIT',
        createsEquipment: false,
        equipmentTitle: '',
        movementClass: 'UNKNOWN',
        formationRole: null,
        logisticsRole: null,
      };
    }
    const isStation = drawKind === 'POINT' && /радиостанц|станци.*тропосферн|станци.*спутниковой|ретранслятор|аппаратная/.test(low);
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : 'COMMUNICATION',
      layerId: 'COMMUNICATIONS',
      createsForce: true,
      service: 'SIGNAL',
      level: isStation ? 'SQUAD' : level,
      createsEquipment: isStation,
      equipmentTitle: isStation ? name : '',
      movementClass: isStation ? 'WHEELED' : 'UNKNOWN',
      formationRole: drawKind === 'AREA' ? 'AREA_ONLY' : null,
      logisticsRole: null,
    };
  }

  // 10. Разгранлинии, удары, задачи и рубежи из 02разг линии.doc (с выделением рубежей/районов с войсками!)
  if (symbol.forceType === 'BOUNDARY_LINES' && !FORCE_BEARING_BOUNDARY_IDS.has(symbol.id)) {
    const isStrikeOrTask = /направление.*удара|направление.*атаки|контрудар|отход|окружени|рейд|участок прорыва|район огневой контрподготовки/.test(low);
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : isStrikeOrTask ? 'TASK' : 'BOUNDARY',
      layerId: isStrikeOrTask ? 'TRUE_FORCES' : 'REFERENCE',
      createsForce: false,
      service,
      level: 'UNIT',
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: drawKind === 'AREA' || (!isStrikeOrTask && drawKind === 'LINE') ? 'AREA_ONLY' : null,
      logisticsRole: null,
    };
  }

  // 11. Огневые задачи артиллерии/авиации, зоны разведки, полосы пролёта и секторы помех без собственного подразделения
  if (
    /заградительный огонь|сосредоточенный огонь|огневой вал|зона ответственности за ведение разведки|полоса пролета|передача целей|сектор.*радиопомех|сектор.*подавления|астрономо-геодезический пункт|укрытия —/.test(low)
    && !FORCE_BEARING_BOUNDARY_IDS.has(symbol.id)
  ) {
    return {
      markerKind: drawKind === 'AREA' ? 'AREA' : drawKind === 'LINE' ? 'BOUNDARY' : 'TASK',
      layerId: 'REFERENCE',
      createsForce: false,
      service,
      level: 'UNIT',
      createsEquipment: false,
      equipmentTitle: '',
      movementClass: 'UNKNOWN',
      formationRole: drawKind === 'AREA' ? 'AREA_ONLY' : null,
      logisticsRole: null,
    };
  }

  // 12. Отдельные образцы вооружения, боевой и специальной техники на точке (Танк, БМП, БТР, орудия, ПТРК, ЗРК, ЛА, корабли, РЛС)
  const isSingleEquipment = drawKind === 'POINT' && (
    /^танк(?=$|[^а-яёa-z0-9])|боевая машина|боевая разведывательная машина|бронетранспортер|^автомобиль(?=$|[^а-яёa-z0-9])|тягачи|мотоцикл|пулемет|гранатомет|противотанков.*ружь|противотанков.*комплекс|птрк|пушк|гаубиц|оруди|миномет|самоходн.*артиллерийск|боевая машина реактивной|пусковая установка|тактическ.*ракет|оперативно-тактическ.*ракет|стратегическ.*ракет|зенитн.*установк|зенитн.*комплекс|общее обозначение летательных|обозначение самолетов|вертолет|дирижабль|аэростат|беспилотн|общее обозначение боевых кораблей|обозначение кораблей|подводная лодка|боевой катер|космический аппарат|космический корабль|орбитальная станция|радиолокационн.*станц|подвижные станции.*радиопомех|передатчик радиопомех|звуковещательн.*станц|метеостанц|путепрокладчик|мостоукладчик|инженерн.*машин|машина разминирования|экскаватор|установка разминирования|дымовая машина|разведывательная химическая машина|авторазливочная станция/.test(low)
  );
  if (isSingleEquipment) {
    const isTracked = /танк|боевая машина пехоты|боевая машина десанта|гусеничн|самоходн|путепрокладчик|мостоукладчик|инженерн.*машин/.test(low);
    const isWheeled = /автомобил|бронетранспортер|колесн|мотоцикл|авторазливочн/.test(low);
    const isCargoVehicle = /^автомобиль(?=$|[^а-яёa-z0-9])|тягачи — автомобильный/.test(low);
    return {
      markerKind: 'FORCE',
      layerId: 'TRUE_FORCES',
      createsForce: true,
      service: isCargoVehicle ? 'LOGISTICS' : service,
      level: 'SQUAD',
      createsEquipment: true,
      equipmentTitle: name,
      movementClass: isTracked ? 'TRACKED' : isWheeled ? 'WHEELED' : 'UNKNOWN',
      formationRole: null,
      logisticsRole: isCargoVehicle ? 'TRANSPORT' : null,
    };
  }

  // 13. Подразделения, части, соединения и объединения (на точке, рубеже или в районе обороны/сосредоточения)
  const isReserve = /резерв|второго эшелона/.test(low);
  return {
    markerKind: drawKind === 'AREA' ? 'AREA' : drawKind === 'LINE' ? 'BOUNDARY' : 'FORCE',
    layerId: 'TRUE_FORCES',
    createsForce: true,
    service,
    level,
    createsEquipment: false,
    equipmentTitle: '',
    movementClass: 'UNKNOWN',
    formationRole: drawKind === 'AREA' || drawKind === 'LINE' ? (isReserve ? 'RESERVE' : 'ECHELON') : null,
    logisticsRole: null,
  };
}

function resolveSymbol(symbolId: string, catalog?: readonly SymbolDefinition[]): SymbolDefinition | null {
  const banner = findStaffBannerSymbol(symbolId);
  if (banner) return banner;
  const fromCatalog = catalog?.find(item => item.id === symbolId);
  if (fromCatalog) return fromCatalog;
  try { return getSymbol(symbolId); } catch { return null; }
}

export function conciseCatalogName(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/^(?:Общее обозначение|Обозначение)\s+/iu, '')
    .replace(/^Пункт управления\s+/iu, 'ПУ ')
    .replace(/\bВооруженных\s+Сил\b/giu, 'ВС')
    .replace(/Вооруженных\s+Сил/giu, 'ВС')
    .replace(/;\s*.*$/u, '')
    .replace(/,\s*(?:исходный район|рубеж ввода)\s+.*$/iu, '')
    .replace(/\s+соединений,\s*частей,\s*подразделений\s*[—–-]\s*/iu, ' — ')
    .replace(/\s+с\s+(?:указанием|обозначением)\s+.*$/iu, '')
    .replace(/\s*\([^)]{24,}\)/g, '')
    .replace(/\.\s*$/, '')
    .trim();
  const capitalized = trimmed ? `${trimmed[0]!.toUpperCase()}${trimmed.slice(1)}` : 'Формирование';
  return capitalized.length > 52 ? `${capitalized.slice(0, 49).trimEnd()}…` : capitalized;
}

function shortForceTitle(marker: MapMarker, symbol: SymbolDefinition | null, ordinal: number): string {
  const manual = marker.name?.trim();
  if (manual) return manual;
  const customLabels = Object.values(marker.symbol.labels ?? {}).map(v => v.trim()).filter(Boolean).join(' ');
  const cleanName = conciseCatalogName(symbol?.name ?? 'Формирование');
  if (customLabels) return `${customLabels} (${cleanName})`;
  const sampleInsc = sanitizeSampleLabel(
    (symbol?.inscriptions ?? [])
      .map(item => item.text.trim())
      .filter(text => text.length > 0 && text.length <= 20 && !/^№/.test(text))
      .slice(0, 2)
      .join(' '),
  );
  if (sampleInsc && sampleInsc.length <= 18 && /\d|[а-яА-Я]/.test(sampleInsc)) {
    return `${sampleInsc} — ${cleanName} № ${ordinal}`;
  }
  return `${cleanName} № ${ordinal}`;
}

/**
 * Синхронизирует раздел «Силы и МТО» (forces, equipment, formation, logistics) с нанесёнными
 * на карту исходной обстановки условными знаками, сохраняя все ручные правки пользователя.
 */
export function syncDraftWithInitialMap(
  draft: PreparationDraft,
  map: InitialSituationMap,
  catalog?: readonly SymbolDefinition[],
): PreparationDraft {
  const at = map.initialOperationalAt || draft.updatedAt;
  const defaultSideId = draft.sides?.[0]?.id ?? 'red';
  const activeMarkers = map.markers.filter(marker => marker.geometry !== null);
  const activeMarkerIds = new Set(activeMarkers.map(marker => marker.id));
  const protectedForceIds = new Set([
    ...draft.readinessStates.filter(s => s.subjectKind === 'FORCE').map(s => s.subjectId),
  ]);

  // 1. Удаляем автосозданные с карты силы, чьи маркеры были удалены с карты (если на них нет внешних ссылок),
  // а у ручных сил очищаем устаревшие ссылки на удалённые маркеры.
  const removedAutoForceIds = new Set<string>();
  let nextForces: ScenarioForce[] = [];
  for (const force of draft.forces) {
    const src = force.source.sourceId;
    if (src.startsWith(AUTO_SOURCE_PREFIX)) {
      const originMarkerId = src.slice(AUTO_SOURCE_PREFIX.length);
      if (!activeMarkerIds.has(originMarkerId) && !protectedForceIds.has(force.id)) {
        removedAutoForceIds.add(force.id);
        continue;
      }
    }
    const taskVal = force.position.task.status === 'KNOWN' && force.position.task.value && typeof force.position.task.value === 'object' && !Array.isArray(force.position.task.value)
      ? force.position.task.value as { title?: string; markerId?: string }
      : null;
    if (taskVal?.markerId && !activeMarkerIds.has(taskVal.markerId)) {
      nextForces.push({
        ...force,
        position: {
          ...force.position,
          geometry: { status: 'UNKNOWN', reason: 'Объект исходной карты удалён' },
          area: force.position.area.status === 'KNOWN' && force.position.area.value === taskVal.markerId
            ? { status: 'UNKNOWN', reason: 'Район удалён с карты' }
            : force.position.area,
          task: taskVal.title
            ? { status: 'KNOWN', value: { title: taskVal.title } }
            : { status: 'UNKNOWN', reason: 'Задача не поставлена' },
        },
      });
    } else {
      nextForces.push(force);
    }
  }

  // Очищаем автосозданную технику удалённых маркеров/сил
  const existingRows = draft.equipment
    .filter(holding => !removedAutoForceIds.has(holding.forceId))
    .filter(holding => !holding.id.startsWith(AUTO_EQ_PREFIX) || activeMarkerIds.has(holding.id.slice(AUTO_EQ_PREFIX.length)))
    .map(equipmentRowFromHolding);
  let nextEquipmentRows = [...existingRows];

  // Счётчик порядковых номеров по виду знака
  const ordinals = new Map<string, number>();
  const markerForceLinks = new Map<string, string>();
  const classifiedMarkers: { marker: MapMarker; symbol: SymbolDefinition | null; cls: MapSymbolClassification; forceId?: string }[] = [];

  for (const marker of activeMarkers) {
    if (marker.sourceId.startsWith('tactical-event:')) continue;
    const symbol = resolveSymbol(marker.symbol.id, catalog);
    const drawKind: 'POINT' | 'LINE' | 'AREA' = marker.geometry!.type === 'Polygon'
      ? 'AREA'
      : marker.geometry!.type === 'LineString'
        ? 'LINE'
        : 'POINT';
    if (!symbol) {
      // Если маркер без знака из современного каталога, но его kind уже задан явно (FORCE, LOGISTICS, ROUTE и т.д.)
      const fallbackCls: MapSymbolClassification = {
        markerKind: marker.kind,
        layerId: marker.layerId,
        createsForce: ['FORCE', 'LOGISTICS', 'MEDICAL', 'REPAIR'].includes(marker.kind),
        service: marker.kind === 'MEDICAL' ? 'MEDICAL' : ['LOGISTICS', 'REPAIR'].includes(marker.kind) ? 'LOGISTICS' : 'COMBINED_ARMS',
        level: 'UNIT',
        createsEquipment: false,
        equipmentTitle: '',
        movementClass: 'UNKNOWN',
        formationRole: marker.kind === 'COMMAND_POST' ? 'CONTROL_POST' : marker.kind === 'ROUTE' ? 'ROUTE' : ['AREA', 'BOUNDARY'].includes(marker.kind) ? 'AREA_ONLY' : null,
        logisticsRole: ['LOGISTICS', 'REPAIR', 'MEDICAL'].includes(marker.kind) ? 'SUPPLY_NODE' : marker.kind === 'ROUTE' ? 'SUPPLY_ROUTE' : null,
      };
      classifiedMarkers.push({ marker, symbol: null, cls: fallbackCls, forceId: marker.links.forceId });
      continue;
    }

    const cls = classifyMapSymbol(symbol, drawKind);
    if (!cls.createsForce) {
      const autoSourceId = `${AUTO_SOURCE_PREFIX}${marker.id}`;
      const stale = nextForces.find(force => force.source.sourceId === autoSourceId);
      if (stale) {
        removedAutoForceIds.add(stale.id);
        nextForces = nextForces.filter(force => force.id !== stale.id);
      }
    }
    const ord = (ordinals.get(symbol.id) ?? 0) + 1;
    ordinals.set(symbol.id, ord);

    let linkedForceId = marker.links.forceId;
    if (cls.createsForce) {
      const autoSourceId = `${AUTO_SOURCE_PREFIX}${marker.id}`;
      const existingForce = nextForces.find(f => (linkedForceId && f.id === linkedForceId) || f.source.sourceId === autoSourceId);
      const sideId = marker.sideId?.trim() || defaultSideId;
      const autoTitle = shortForceTitle(marker, symbol, ord);
      if (existingForce) {
        linkedForceId = existingForce.id;
        const isAuto = existingForce.source.sourceId === autoSourceId;
        const updatedForce: ScenarioForce = {
          ...existingForce,
          identity: {
            ...existingForce.identity,
            sideId,
            ...(isAuto && marker.name?.trim() ? { type: marker.name.trim() } : {}),
          },
          position: {
            ...existingForce.position,
            geometry: { status: 'KNOWN', value: marker.geometry as unknown as JsonValue },
            ...(drawKind === 'AREA' || drawKind === 'LINE' ? { area: { status: 'KNOWN', value: marker.id } } : {}),
          },
        };
        nextForces = nextForces.map(f => f.id === existingForce.id ? updatedForce : f);
      } else {
        const forceId = `${AUTO_FORCE_PREFIX}${marker.id}`;
        const base = createScenarioForce(at, forceId);
        const morale = applyMoralePreset(initialMoralePsych(forceId, at), 'STABLE');
        const createdForce: ScenarioForce = {
          ...base,
          identity: {
            ...base.identity,
            sideId,
            nodeId: `node-${forceId}`,
            type: autoTitle,
            organizationalLevel: cls.level,
            service: cls.service,
            parentId: null,
          },
          state: {
            ...base.state,
            deployed: drawKind !== 'LINE' || marker.kind !== 'COLUMN',
            readiness: 0.85,
            moralePsych: morale as unknown as JsonValue,
          },
          position: {
            ...base.position,
            geometry: { status: 'KNOWN', value: marker.geometry as unknown as JsonValue },
            ...(drawKind === 'AREA' || drawKind === 'LINE' ? { area: { status: 'KNOWN', value: marker.id } } : {}),
            task: { status: 'KNOWN', value: { title: symbol.name, markerId: marker.id } },
          },
          source: { sourceId: autoSourceId, reportedAt: at },
        };
        nextForces.push(createdForce);
        linkedForceId = forceId;
      }
      markerForceLinks.set(marker.id, linkedForceId);

      // 2. Автоматическое добавление единицы техники в «Оснащение» для знаков ВВСТ / огневых средств
      if (cls.createsEquipment && linkedForceId) {
        const eqId = `${AUTO_EQ_PREFIX}${marker.id}`;
        const existingEqIdx = nextEquipmentRows.findIndex(row => row.id === eqId);
        if (existingEqIdx < 0) {
          const sameType = nextEquipmentRows.find(row => row.typeTitle === cls.equipmentTitle);
          const createdRow = newEquipmentRow({
            rows: nextEquipmentRows,
            forceId: linkedForceId,
            typeId: sameType?.typeId,
            typeTitle: cls.equipmentTitle,
            accounting: 'AGGREGATE',
            authorized: 1,
            actual: 1,
            stateCounts: { SERVICEABLE: 1, DEGRADED: 0, UNDER_REPAIR: 0, DAMAGED: 0, DESTROYED: 0, UNKNOWN: 0 },
            characteristics: { movementClass: cls.movementClass },
          });
          nextEquipmentRows.push({ ...createdRow, id: eqId });
        } else {
          const prevRow = nextEquipmentRows[existingEqIdx]!;
          if (prevRow.forceId !== linkedForceId) {
            nextEquipmentRows[existingEqIdx] = { ...prevRow, forceId: linkedForceId };
          }
        }
      }
    }

    classifiedMarkers.push({ marker, symbol, cls, forceId: linkedForceId });
  }

  const validForceIds = new Set(nextForces.map(f => f.id));

  // 3. Синхронизация «Построения» (draft.formation)
  const hasFormationMarkers = classifiedMarkers.some(item => item.cls.formationRole !== null);
  let nextFormation: FormationPlan | null = draft.formation;
  if (hasFormationMarkers || draft.formation) {
    const basePlan = draft.formation ?? emptyFormationPlan(at);
    // Убираем устаревшие автозаписи построения для удалённых маркеров или удалённых сил
    const keptAreas = basePlan.areas.filter(area => !area.id.startsWith('map-') ? (activeMarkerIds.has(area.id) || basePlan.echelons.some(e => !e.id.startsWith(AUTO_ECHELON_PREFIX) && e.areaId === area.id)) : activeMarkerIds.has(area.id));
    const areaMap = new Map(keptAreas.map(a => [a.id, a]));
    const routeMap = new Map(
      basePlan.routes
        .filter(r => activeMarkerIds.has(r.id) || basePlan.columns.some(c => c.routeId === r.id))
        .map(r => [r.id, r]),
    );
    const controlPosts = basePlan.controlPosts.filter(cp => !cp.id.startsWith(AUTO_CP_PREFIX) || activeMarkerIds.has(cp.id.slice(AUTO_CP_PREFIX.length)));
    let echelons = basePlan.echelons
      .filter(e => (!e.id.startsWith(AUTO_ECHELON_PREFIX) || activeMarkerIds.has(e.id.slice(AUTO_ECHELON_PREFIX.length))) && e.forceIds.every(id => validForceIds.has(id)));
    let reserves = basePlan.reserves
      .filter(r => (!r.id.startsWith(AUTO_RESERVE_PREFIX) || activeMarkerIds.has(r.id.slice(AUTO_RESERVE_PREFIX.length))) && r.forceIds.every(id => validForceIds.has(id)));
    const supportGroups = basePlan.supportGroups.filter(g => g.forceIds.every(id => validForceIds.has(id)));
    const columns = basePlan.columns.filter(c => c.forceIds.every(id => validForceIds.has(id)));

    const assignedForces = new Set<string>([
      ...echelons.flatMap(e => e.forceIds),
      ...reserves.flatMap(r => r.forceIds),
      ...supportGroups.flatMap(g => g.forceIds),
    ]);

    for (const { marker, symbol, cls, forceId } of classifiedMarkers) {
      if (!cls.formationRole) continue;
      if (cls.formationRole === 'CONTROL_POST') {
        const cpId = `${AUTO_CP_PREFIX}${marker.id}`;
        const nodeTitle = marker.name?.trim() || symbol?.name || marker.id;
        if (!controlPosts.some(cp => cp.id === cpId || cp.id === marker.id)) {
          controlPosts.push({ id: cpId, role: 'MAIN', nodeId: nodeTitle, available: true });
        }
      } else if (cls.formationRole === 'ROUTE' && marker.geometry?.type === 'LineString') {
        if (!routeMap.has(marker.id)) {
          const status = marker.passable === false ? 'CLOSED' : 'OPEN';
          routeMap.set(marker.id, { id: marker.id, status, capacityColumns: null, crossingCapacityTonnes: marker.crossingCapacityTonnes ?? null, intersectsRouteIds: [] });
        }
      } else if (cls.formationRole === 'AREA_ONLY' || cls.formationRole === 'ECHELON' || cls.formationRole === 'RESERVE') {
        const areaKind = marker.kind === 'BOUNDARY' || marker.geometry?.type === 'LineString' ? 'LINE' : 'AREA';
        if (!areaMap.has(marker.id)) {
          areaMap.set(marker.id, { id: marker.id, kind: areaKind, capacityForces: null });
        }
        if (forceId && validForceIds.has(forceId) && !assignedForces.has(forceId)) {
          if (cls.formationRole === 'RESERVE') {
            reserves = [...reserves, { id: `${AUTO_RESERVE_PREFIX}${marker.id}`, forceIds: [forceId], areaId: marker.id, readyAt: at, dependsOn: [] }];
            assignedForces.add(forceId);
          } else if (cls.formationRole === 'ECHELON') {
            const nextOrder = Math.max(0, ...echelons.map(item => item.order)) + 1;
            echelons = [...echelons, { id: `${AUTO_ECHELON_PREFIX}${marker.id}`, order: nextOrder, forceIds: [forceId], areaId: marker.id, readyAt: at, dependsOn: [] }];
            assignedForces.add(forceId);
          }
        }
      }
    }

    // Гарантируем, что все areaId у элементов построения присутствуют в areas
    for (const elem of [...echelons, ...reserves, ...supportGroups]) {
      if (!areaMap.has(elem.areaId)) areaMap.set(elem.areaId, { id: elem.areaId, kind: 'AREA', capacityForces: null });
    }
    // Гарантируем наличие обязательных MAIN и ALTERNATE пунктов управления
    if (!controlPosts.some(cp => cp.role === 'MAIN')) controlPosts.push({ id: 'main-cp', role: 'MAIN', nodeId: 'hq', available: true });
    if (!controlPosts.some(cp => cp.role === 'ALTERNATE')) controlPosts.push({ id: 'alternate-cp', role: 'ALTERNATE', nodeId: 'hq', available: true });

    nextFormation = {
      ...basePlan,
      areas: [...areaMap.values()],
      routes: [...routeMap.values()],
      controlPosts,
      echelons,
      reserves,
      supportGroups,
      columns,
    };
  }

  // 4. Синхронизация «Снабжения» (draft.logistics)
  const hasLogisticsMarkers = classifiedMarkers.some(item => item.cls.logisticsRole !== null);
  let nextLogistics: SupplyPlan | null = draft.logistics;
  if (hasLogisticsMarkers || draft.logistics) {
    const baseSupply = draft.logistics ?? emptySupplyPlan();
    const nodes = (baseSupply.nodes ?? []).filter(n => !n.id.startsWith(AUTO_NODE_PREFIX) || activeMarkerIds.has(n.id.slice(AUTO_NODE_PREFIX.length)));
    const transports = (baseSupply.transports ?? []).filter(t => !t.id.startsWith(AUTO_TRANSPORT_PREFIX) || activeMarkerIds.has(t.id.slice(AUTO_TRANSPORT_PREFIX.length)));
    const routes = baseSupply.routes.filter(r => r.requestIds.length > 0 || activeMarkerIds.has(r.routeId));

    let ordNode = 0;
    let ordTr = 0;
    for (const { marker, symbol, cls } of classifiedMarkers) {
      if (!cls.logisticsRole) continue;
      if (cls.logisticsRole === 'SUPPLY_NODE') {
        ordNode += 1;
        const nodeId = `${AUTO_NODE_PREFIX}${marker.id}`;
        if (!nodes.some(n => n.id === nodeId)) {
          nodes.push({ id: nodeId, remainingStorageCapacity: null, throughputQuantityPerHour: null, queuedQuantity: 0 });
        }
      } else if (cls.logisticsRole === 'TRANSPORT') {
        ordTr += 1;
        const trId = `${AUTO_TRANSPORT_PREFIX}${marker.id}`;
        if (!transports.some(t => t.id === trId)) {
          transports.push({
            id: trId,
            status: 'SERVICEABLE',
            remainingCapacityQuantity: null,
            remainingWeightTonnes: null,
            remainingVolumeM3: null,
          });
        }
        if (marker.kind === 'ROUTE' && marker.geometry?.type === 'LineString' && !routes.some(r => r.routeId === marker.id)) {
          routes.push({ routeId: marker.id, requestIds: [], status: marker.passable === false ? 'CLOSED' : 'OPEN' });
        }
      } else if (cls.logisticsRole === 'SUPPLY_ROUTE' && marker.geometry?.type === 'LineString') {
        if (!routes.some(r => r.routeId === marker.id)) {
          routes.push({ routeId: marker.id, requestIds: [], status: marker.passable === false ? 'CLOSED' : 'OPEN' });
        }
      }
      void symbol; void ordNode; void ordTr;
    }

    nextLogistics = {
      ...baseSupply,
      routes,
      nodes,
      transports,
    };
  }

  // 5. Прописываем двустороннюю ссылку links.forceId в маркеры карты (только если map в состоянии DRAFT)
  let syncedMap = map;
  if (map.state === 'DRAFT') {
    let markersChanged = false;
    const updatedMarkers = map.markers.map(marker => {
      const linkedId = markerForceLinks.get(marker.id);
      if (linkedId && marker.links.forceId !== linkedId) {
        markersChanged = true;
        return { ...marker, links: { ...marker.links, forceId: linkedId } };
      }
      if (marker.links.forceId && !validForceIds.has(marker.links.forceId)) {
        markersChanged = true;
        const { forceId: _removed, ...restLinks } = marker.links;
        return { ...marker, links: restLinks };
      }
      return marker;
    });
    if (markersChanged) {
      syncedMap = { ...map, markers: updatedMarkers };
    }
  }

  return {
    ...draft,
    initialMap: syncedMap,
    forces: nextForces,
    equipment: nextEquipmentRows.map(equipmentHoldingFromRow),
    formation: nextFormation,
    logistics: nextLogistics,
  };
}

export function defaultMapReferenceZoom(bounds: readonly [number, number, number, number]): number {
  const [west, south, east, north] = bounds;
  const clampLat = (lat: number) => Math.max(-85.0511287798066, Math.min(85.0511287798066, lat));
  const mercY = (lat: number) => {
    const sin = Math.sin((clampLat(lat) * Math.PI) / 180);
    return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 512;
  };
  const dx = Math.max(1e-6, (Math.abs(east - west) / 360) * 512);
  const dy = Math.max(1e-6, Math.abs(mercY(south) - mercY(north)));
  const z = Math.log2(Math.min(960 / dx, 640 / dy));
  return Math.round(Math.max(3, Math.min(18, z)) * 100) / 100;
}

export function markerDisplayTitle(draft: PreparationDraft, rawId: string): string {
  const cleanId = rawId.replace(/^(?:map-node-|map-tr-|map-cp-|map-res-)/, '');
  const marker = draft.initialMap?.markers.find(item => item.id === rawId || item.id === cleanId);
  if (!marker) return rawId;
  const custom = marker.name?.trim();
  const symName = resolveSymbol(marker.symbol.id)?.name;
  const base = custom ? conciseCatalogName(custom) : (symName ? conciseCatalogName(symName) : rawId);
  const customLabel = Object.values(marker.symbol.labels ?? {}).map(v => v.trim()).filter(Boolean).join(' ');
  return customLabel && customLabel.length <= 36 && !base.includes(customLabel) ? `${base} (${customLabel})` : base;
}

export function humanizeDraftIds(message: string, draft: PreparationDraft): string {
  let result = message;
  for (const marker of draft.initialMap?.markers ?? []) {
    if (marker.id && result.includes(marker.id)) {
      result = result.replaceAll(marker.id, `«${markerDisplayTitle(draft, marker.id)}»`);
    }
  }
  for (const force of draft.forces) {
    if (force.id && result.includes(force.id)) {
      result = result.replaceAll(force.id, `«${force.identity.type}»`);
    }
  }
  return result;
}
