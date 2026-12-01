import type { PreparationDraft } from '../scenario/preparation-draft';
import { defaultScenarioSides } from '../scenario/sides';

export type CommandMode = 'TEAM_VS_COMPUTER' | 'TEAM_VS_TEAM';
export const COMMAND_MODES: readonly CommandMode[] = ['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM'];
export const COMMAND_MODE_LABELS: Record<CommandMode, string> = {
  TEAM_VS_COMPUTER: 'Команда против компьютера',
  TEAM_VS_TEAM: 'Команда против команды',
};

export type AgentBoldness = 'CAUTIOUS' | 'BOLD' | 'RECKLESS';
export const AGENT_BOLDNESS_LABELS: Record<AgentBoldness, string> = {
  CAUTIOUS: 'Осторожный',
  BOLD: 'Решительный',
  RECKLESS: 'Безрассудный',
};

export type StaffAreaId =
  | 'DIRECTIONS'
  | 'INTELLIGENCE'
  | 'FIRES'
  | 'AIR_AND_AIR_DEFENSE'
  | 'DRONES_AND_EW'
  | 'LOGISTICS'
  | 'COMMUNICATIONS'
  | 'ENGINEERING_AND_PROTECTION';
export const STAFF_AREAS: readonly StaffAreaId[] = [
  'DIRECTIONS',
  'INTELLIGENCE',
  'FIRES',
  'AIR_AND_AIR_DEFENSE',
  'DRONES_AND_EW',
  'LOGISTICS',
  'COMMUNICATIONS',
  'ENGINEERING_AND_PROTECTION',
];
export const STAFF_AREA_LABELS: Record<StaffAreaId, string> = {
  DIRECTIONS: 'Направления',
  INTELLIGENCE: 'Разведка',
  FIRES: 'Огонь',
  AIR_AND_AIR_DEFENSE: 'Авиация и ПВО',
  DRONES_AND_EW: 'БПЛА и РЭБ',
  LOGISTICS: 'Тыл',
  COMMUNICATIONS: 'Связь',
  ENGINEERING_AND_PROTECTION: 'Инженерия и защита',
};

export type MajorEventKind =
  | 'DAM_BREACH'
  | 'NPP_ACCIDENT'
  | 'SABOTAGE'
  | 'CHEMICAL_PLANT'
  | 'GRID_COLLAPSE'
  | 'OTHER';
export const MAJOR_EVENT_KIND_LABELS: Record<MajorEventKind, string> = {
  DAM_BREACH: 'Прорыв плотины',
  NPP_ACCIDENT: 'Авария на АЭС',
  SABOTAGE: 'Диверсия',
  CHEMICAL_PLANT: 'Химическое предприятие',
  GRID_COLLAPSE: 'Обрушение сети',
  OTHER: 'Прочее',
};

export type ModernAssetKind =
  | 'RECON_DRONE'
  | 'STRIKE_DRONE'
  | 'LOITERING_MUNITION'
  | 'EW_SYSTEM'
  | 'AIR_DEFENSE'
  | 'MISSILE_LAUNCHER'
  | 'ARTILLERY'
  | 'MLRS'
  | 'AIRCRAFT'
  | 'SATELLITE_PASS'
  | 'REMOTE_MINING'
  | 'SPECIAL_FORCES';
export const MODERN_ASSET_KIND_LABELS: Record<ModernAssetKind, string> = {
  RECON_DRONE: 'Разведывательный БПЛА',
  STRIKE_DRONE: 'Ударный БПЛА',
  LOITERING_MUNITION: 'Барражирующий боеприпас',
  EW_SYSTEM: 'Средство РЭБ',
  AIR_DEFENSE: 'ПВО',
  MISSILE_LAUNCHER: 'Пусковая установка',
  ARTILLERY: 'Артиллерия',
  MLRS: 'РСЗО',
  AIRCRAFT: 'Авиация',
  SATELLITE_PASS: 'Проход спутника',
  REMOTE_MINING: 'Дистанционное минирование',
  SPECIAL_FORCES: 'Спецподразделения',
};

export type SkyDensity = 'LOW' | 'HIGH' | 'SATURATED';
export const SKY_DENSITY_LABELS: Record<SkyDensity, string> = {
  LOW: 'Низкая',
  HIGH: 'Высокая',
  SATURATED: 'Насыщенная',
};

export type CommandScenario = Readonly<{
  schemaVersion: 1;
  modes: readonly CommandMode[];
  sides: readonly Readonly<{ sideId: string; playable: boolean; agentBoldness: AgentBoldness }>[];
  directions: readonly Readonly<{ id: string; name: string; sideId: string }>[];
  objectives: readonly Readonly<{
    id: string;
    sideId: string;
    directionId: string;
    title: string;
    lineMarkerId: string | null;
    deadlineAt: string;
  }>[];
  plannedIndicators: readonly Readonly<{
    id: string;
    sideId: string;
    indicatorId: string;
    at: string;
    value: number;
  }>[];
  time: Readonly<{
    startAt: string;
    endAt: string;
    tempo: number;
    checkpointEveryOperationalMinutes: number;
    checkpointsOnMajorEvents: boolean;
  }>;
  completion: Readonly<{ onObjectiveOutcome: boolean; combatIneffectivePercent: number | null }>;
  escalation: readonly Readonly<{ at: string; intensity: number }>[];
  majorEvents: readonly Readonly<{
    id: string;
    kind: MajorEventKind;
    title: string;
    markerId: string | null;
    from: string;
    to: string;
    probability: number;
  }>[];
  skyAreas: readonly Readonly<{ id: string; sideId: string; markerId: string | null; density: SkyDensity }>[];
  modernAssets: readonly Readonly<{ id: string; sideId: string; kind: ModernAssetKind; quantity: number }>[];
  staffAreas: readonly StaffAreaId[];
}>;

function addDaysIso(iso: string, days: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

export function defaultCommandScenario(draft: PreparationDraft): CommandScenario {
  const sides = draft.sides ?? defaultScenarioSides();
  const startAt = draft.initialMap?.initialOperationalAt ?? draft.updatedAt;
  const endAt = addDaysIso(startAt, 3);
  return {
    schemaVersion: 1,
    modes: ['TEAM_VS_COMPUTER'],
    sides: sides.map(side => ({ sideId: side.id, playable: true, agentBoldness: 'BOLD' })),
    directions: [],
    objectives: [],
    plannedIndicators: [],
    time: {
      startAt,
      endAt,
      tempo: 24,
      checkpointEveryOperationalMinutes: 300,
      checkpointsOnMajorEvents: true,
    },
    completion: { onObjectiveOutcome: true, combatIneffectivePercent: 40 },
    escalation: [
      { at: startAt, intensity: 0.3 },
      { at: endAt, intensity: 0.9 },
    ],
    majorEvents: [],
    skyAreas: [],
    modernAssets: [],
    staffAreas: [...STAFF_AREAS],
  };
}