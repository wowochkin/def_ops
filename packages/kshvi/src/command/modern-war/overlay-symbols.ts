import { SCRIPTED_INCIDENT_KINDS } from './scripted';
import type { NodeKind, NodeStatus, ScriptedIncidentKind, TerrainZoneKind } from './types';

export type OverlayElement =
  | TerrainZoneKind
  | 'NODE_BRIDGE'
  | 'NODE_DEPOT'
  | 'NODE_COMMAND_POST'
  | 'NODE_BATTERY'
  | 'AD_ZONE'
  | 'SKY_AREA'
  | 'LAUNCH_SIGNATURE'
  | 'SATELLITE_PASS'
  | 'SABOTAGE_GROUP'
  | 'AIR_RAID';

export const MODERN_OVERLAY_SYMBOLS: Readonly<Record<OverlayElement, string | null>> = {
  MINEFIELD: null,
  FLOOD: null,
  EXCLUSION: null,
  CONTAMINATION: null,
  EW_COMMS: 'source-147-1',
  EW_GNSS: 'source-147-1',
  BLACKOUT: null,
  RESTRICTED: null,
  NODE_BRIDGE: null,
  NODE_DEPOT: null,
  NODE_COMMAND_POST: 'source-13-1',
  NODE_BATTERY: 'source-92-1',
  AD_ZONE: 'source-64-1',
  SKY_AREA: null,
  LAUNCH_SIGNATURE: 'source-108-1',
  SATELLITE_PASS: null,
  SABOTAGE_GROUP: null,
  AIR_RAID: null,
};

export const TERRAIN_ZONE_LABELS: Readonly<Record<TerrainZoneKind, string>> = {
  MINEFIELD: 'Минное поле',
  FLOOD: 'Затопление',
  EXCLUSION: 'Закрытая зона',
  CONTAMINATION: 'Зона заражения',
  EW_COMMS: 'Подавление связи',
  EW_GNSS: 'Подавление навигации',
  BLACKOUT: 'Нет электроснабжения',
  RESTRICTED: 'Район ограничения',
};

export const NODE_KIND_LABELS: Readonly<Record<NodeKind, string>> = {
  BRIDGE: 'Мост',
  DEPOT: 'Склад',
  COMMAND_POST: 'Пункт управления',
  BATTERY: 'Батарея',
};

export const NODE_STATUS_LABELS: Readonly<Record<NodeStatus, string>> = {
  INTACT: 'Цел',
  DESTROYED: 'Разрушен',
  FLOODED: 'Затоплен',
};

export const ZONE_CERTAINTY_LABELS: Readonly<Record<'KNOWN' | 'SUSPECTED', string>> = {
  KNOWN: 'Известно',
  SUSPECTED: 'Предполагается',
};

const INCIDENT_LABEL_BY_KIND: Record<ScriptedIncidentKind, string> = {
  ARTILLERY_STRIKE: 'Огневой налёт',
  MINING: 'Инженерные заграждения',
  DRONE_SWARM: 'Воздушное воздействие',
  BRIDGE_DEMOLITION: 'Разрушение переправы',
  MISSILE_STRIKE: 'Высокоточный удар',
  EW_JAMMING: 'Радиоэлектронная борьба',
  SABOTAGE_AMBUSH: 'Диверсионные действия',
  SMOKE_CBRN: 'РХБ обстановка',
};

export const INCIDENT_KIND_LABELS = Object.fromEntries(
  SCRIPTED_INCIDENT_KINDS.map(kind => [kind, INCIDENT_LABEL_BY_KIND[kind]]),
) as Readonly<Record<ScriptedIncidentKind, string>>;