import {
  MODERN_ASSET_KIND_LABELS,
  STAFF_AREAS,
  type CommandScenario,
  type ModernAssetKind,
} from './command-scenario';
import { COMMAND_INDICATORS } from './indicator-catalog';

export const REFERENCE_MARKER_IDS = {
  dam: 'ref-dam',
  npp: 'ref-npp',
  skyNorth: 'ref-sky-north',
  skySouth: 'ref-sky-south',
  lineNorth: 'ref-line-north',
  lineSouth: 'ref-line-south',
} as const;

function addDaysIso(iso: string, days: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

function addHoursIso(iso: string, hours: number): string {
  const date = new Date(iso);
  date.setUTCHours(date.getUTCHours() + hours);
  return date.toISOString();
}

function catalogIndicatorsByGroup(minGroups: number): readonly (typeof COMMAND_INDICATORS)[number][] {
  const seen = new Set<string>();
  const picked: (typeof COMMAND_INDICATORS)[number][] = [];
  for (const item of COMMAND_INDICATORS) {
    if (seen.has(item.group)) continue;
    seen.add(item.group);
    picked.push(item);
    if (picked.length >= minGroups) break;
  }
  return picked;
}

function plannedIndicatorsForSide(
  sideId: string,
  times: readonly string[],
  prefix: string,
): CommandScenario['plannedIndicators'] {
  const indicators = catalogIndicatorsByGroup(10);
  const rows: CommandScenario['plannedIndicators'][number][] = [];
  for (const [timeIndex, at] of times.entries()) {
    for (const [groupIndex, indicator] of indicators.entries()) {
      rows.push({
        id: `${prefix}-${timeIndex}-${groupIndex}`,
        sideId,
        indicatorId: indicator.id,
        at,
        value: 50 + groupIndex + timeIndex,
      });
    }
  }
  return rows;
}

const MODERN_ASSET_KINDS = Object.keys(MODERN_ASSET_KIND_LABELS) as ModernAssetKind[];

export function referenceCommandScenario(startAt: string): CommandScenario {
  const endAt = addDaysIso(startAt, 3);
  const midAt = addHoursIso(startAt, 36);
  const planTimes = [startAt, midAt, endAt] as const;

  return {
    schemaVersion: 1,
    modes: ['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM'],
    sides: [
      { sideId: 'red', playable: true, agentBoldness: 'BOLD' },
      { sideId: 'blue', playable: true, agentBoldness: 'BOLD' },
    ],
    directions: [
      { id: 'ref-dir-red-north', name: 'Северное', sideId: 'red' },
      { id: 'ref-dir-red-east', name: 'Восточное', sideId: 'red' },
      { id: 'ref-dir-blue-west', name: 'Западное', sideId: 'blue' },
      { id: 'ref-dir-blue-center', name: 'Центральное', sideId: 'blue' },
      { id: 'ref-dir-blue-south', name: 'Южное', sideId: 'blue' },
    ],
    objectives: [
      {
        id: 'ref-obj-red-north',
        sideId: 'red',
        directionId: 'ref-dir-red-north',
        title: 'Выход к северному рубежу',
        lineMarkerId: REFERENCE_MARKER_IDS.lineNorth,
        deadlineAt: endAt,
      },
      {
        id: 'ref-obj-red-east',
        sideId: 'red',
        directionId: 'ref-dir-red-east',
        title: 'Удержание восточного участка',
        lineMarkerId: REFERENCE_MARKER_IDS.lineNorth,
        deadlineAt: endAt,
      },
      {
        id: 'ref-obj-blue-west',
        sideId: 'blue',
        directionId: 'ref-dir-blue-west',
        title: 'Закрепление на западном рубеже',
        lineMarkerId: REFERENCE_MARKER_IDS.lineSouth,
        deadlineAt: endAt,
      },
      {
        id: 'ref-obj-blue-center',
        sideId: 'blue',
        directionId: 'ref-dir-blue-center',
        title: 'Продвижение в центральном направлении',
        lineMarkerId: REFERENCE_MARKER_IDS.lineSouth,
        deadlineAt: endAt,
      },
      {
        id: 'ref-obj-blue-south',
        sideId: 'blue',
        directionId: 'ref-dir-blue-south',
        title: 'Выход к южному рубежу',
        lineMarkerId: REFERENCE_MARKER_IDS.lineSouth,
        deadlineAt: endAt,
      },
    ],
    plannedIndicators: [
      ...plannedIndicatorsForSide('red', planTimes, 'ref-plan-red'),
      ...plannedIndicatorsForSide('blue', planTimes, 'ref-plan-blue'),
    ],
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
      { at: addHoursIso(startAt, 18), intensity: 0.4625 },
      { at: midAt, intensity: 0.625 },
      { at: addHoursIso(startAt, 54), intensity: 0.7875 },
      { at: endAt, intensity: 0.95 },
    ],
    majorEvents: [
      {
        id: 'ref-event-dam',
        kind: 'DAM_BREACH',
        title: 'Прорыв плотины',
        markerId: REFERENCE_MARKER_IDS.dam,
        from: startAt,
        to: midAt,
        probability: 0.4,
      },
      {
        id: 'ref-event-npp',
        kind: 'NPP_ACCIDENT',
        title: 'Авария на АЭС',
        markerId: REFERENCE_MARKER_IDS.npp,
        from: midAt,
        to: endAt,
        probability: 0.35,
      },
      {
        id: 'ref-event-sabotage',
        kind: 'SABOTAGE',
        title: 'Диверсия',
        markerId: null,
        from: startAt,
        to: endAt,
        probability: 0.25,
      },
    ],
    skyAreas: [
      {
        id: 'ref-sky-north',
        sideId: 'red',
        markerId: REFERENCE_MARKER_IDS.skyNorth,
        density: 'SATURATED',
      },
      {
        id: 'ref-sky-south',
        sideId: 'blue',
        markerId: REFERENCE_MARKER_IDS.skySouth,
        density: 'HIGH',
      },
    ],
    modernAssets: [
      ...MODERN_ASSET_KINDS.map((kind, index) => ({
        id: `ref-asset-red-${kind.toLowerCase()}`,
        sideId: 'red',
        kind,
        quantity: index + 1,
      })),
      ...MODERN_ASSET_KINDS.map((kind, index) => ({
        id: `ref-asset-blue-${kind.toLowerCase()}`,
        sideId: 'blue',
        kind,
        quantity: index + 1,
      })),
    ],
    staffAreas: [...STAFF_AREAS],
  };
}