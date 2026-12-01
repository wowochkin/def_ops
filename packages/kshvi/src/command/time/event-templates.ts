import type { CatalogEffect } from '../../../../kshvi-events/src/model/event-effect';
import type { EventCategory, EventParameter, EventTemplate } from '../../../../kshvi-events/src/model/event-template';
import type { CommandUnit } from '../operation/types';
import type { CommandScenario, StaffAreaId } from '../command-scenario';
import type { InfrastructureNode, ScriptedIncidentKind } from '../modern-war/types';
import { COMMAND_FLOW } from './coefficients';

export const AREA_EVENT_CATEGORY: Readonly<Record<StaffAreaId, EventCategory>> = {
  DIRECTIONS: 'maneuver',
  INTELLIGENCE: 'reconnaissance',
  FIRES: 'combat',
  AIR_AND_AIR_DEFENSE: 'interaction',
  DRONES_AND_EW: 'maintenance',
  LOGISTICS: 'logistics',
  COMMUNICATIONS: 'control',
  ENGINEERING_AND_PROTECTION: 'engineering',
};

export const AREA_UNIT_SERVICES: Readonly<Record<StaffAreaId, readonly CommandUnit['service'][]>> = {
  DIRECTIONS: ['GROUND', 'NAVY'],
  INTELLIGENCE: ['SPECIAL'],
  FIRES: ['MISSILE', 'ARTILLERY'],
  AIR_AND_AIR_DEFENSE: ['AIR', 'AIR_DEFENSE'],
  DRONES_AND_EW: ['DRONES', 'EW'],
  LOGISTICS: ['LOGISTICS'],
  COMMUNICATIONS: ['SIGNALS'],
  ENGINEERING_AND_PROTECTION: ['ENGINEERS', 'PROTECTION'],
};

type EffectKind = 'P' | 'E' | 'A' | 'F' | 'D' | 'L' | 'I';

type CommandEventRow = Readonly<{
  area: StaffAreaId;
  kindId: string;
  title: string;
  effects: readonly Readonly<{ kind: EffectKind; min?: number; max?: number; forceContradiction?: boolean }>[];
  /** Событие происходит на местности как воздействие; effects действуют, только если цели на карте нет. */
  impact?: AutonomousImpact;
}>;

export type AutonomousImpact = Readonly<{
  incidentKind: ScriptedIncidentKind;
  blocksRoute?: boolean;
  nodeKinds?: readonly InfrastructureNode['kind'][];
}>;

const COMMAND_EVENT_ROWS: readonly CommandEventRow[] = [
  { area: 'DIRECTIONS', kindId: 'dir-counterattack', title: 'Контратака противника на направлении', effects: [{ kind: 'P', min: 0.002, max: 0.015 }] },
  { area: 'DIRECTIONS', kindId: 'dir-ambush', title: 'Засада на колонну', effects: [{ kind: 'E', min: 0.01, max: 0.05 }], impact: { incidentKind: 'SABOTAGE_AMBUSH' } },
  { area: 'DIRECTIONS', kindId: 'dir-flank', title: 'Давление на стык объединений', effects: [{ kind: 'P', min: 0.001, max: 0.008 }] },
  { area: 'INTELLIGENCE', kindId: 'int-contact-lost', title: 'Потеряно наблюдение за противником', effects: [{ kind: 'I' }] },
  { area: 'INTELLIGENCE', kindId: 'int-false-position', title: 'Ложное положение противника в донесениях', effects: [{ kind: 'I', forceContradiction: true }] },
  { area: 'INTELLIGENCE', kindId: 'int-recon-loss', title: 'Потеряна разведывательная группа', effects: [{ kind: 'P', min: 0.001, max: 0.004 }] },
  { area: 'FIRES', kindId: 'fir-counterbattery', title: 'Ответный огонь по батарее', effects: [{ kind: 'E', min: 0.02, max: 0.1 }], impact: { incidentKind: 'ARTILLERY_STRIKE' } },
  { area: 'FIRES', kindId: 'fir-ammo-burn', title: 'Перерасход боеприпасов', effects: [{ kind: 'A', min: 0.05, max: 0.2 }] },
  { area: 'FIRES', kindId: 'fir-strike-node', title: 'Удар по узлу в глубине', effects: [{ kind: 'P', min: 0.002, max: 0.01 }], impact: { incidentKind: 'MISSILE_STRIKE' } },
  { area: 'AIR_AND_AIR_DEFENSE', kindId: 'air-raid', title: 'Налёт авиации', effects: [{ kind: 'P', min: 0.001, max: 0.01 }] },
  { area: 'AIR_AND_AIR_DEFENSE', kindId: 'air-ad-gap', title: 'Удар через дыру в ПВО', effects: [{ kind: 'E', min: 0.02, max: 0.08 }] },
  { area: 'AIR_AND_AIR_DEFENSE', kindId: 'air-sortie-loss', title: 'Потеря самолётов на вылете', effects: [{ kind: 'E', min: 0.02, max: 0.06 }] },
  { area: 'DRONES_AND_EW', kindId: 'ew-comms-jam', title: 'Подавление связи', effects: [{ kind: 'D' }], impact: { incidentKind: 'EW_JAMMING' } },
  { area: 'DRONES_AND_EW', kindId: 'ew-nav-spoof', title: 'Подмена навигации', effects: [{ kind: 'D' }] },
  { area: 'DRONES_AND_EW', kindId: 'drone-swarm-loss', title: 'Потеря беспилотников', effects: [{ kind: 'E', min: 0.05, max: 0.2 }] },
  { area: 'DRONES_AND_EW', kindId: 'drone-strike-raid', title: 'Налёт ударных беспилотников', effects: [{ kind: 'E', min: 0.01, max: 0.05 }], impact: { incidentKind: 'DRONE_SWARM' } },
  { area: 'LOGISTICS', kindId: 'log-convoy-delay', title: 'Задержка колонны подвоза', effects: [{ kind: 'F', min: 0.05, max: 0.15 }] },
  { area: 'LOGISTICS', kindId: 'log-depot-hit', title: 'Удар по складу', effects: [{ kind: 'A', min: 0.1, max: 0.3 }], impact: { incidentKind: 'MISSILE_STRIKE', nodeKinds: ['DEPOT'] } },
  { area: 'LOGISTICS', kindId: 'log-road-closed', title: 'Закрыта дорога подвоза', effects: [{ kind: 'F', min: 0.05, max: 0.2 }], impact: { incidentKind: 'MINING', blocksRoute: true } },
  { area: 'COMMUNICATIONS', kindId: 'com-node-down', title: 'Потеря узла связи', effects: [{ kind: 'L' }] },
  { area: 'COMMUNICATIONS', kindId: 'com-delay', title: 'Задержка доведения приказов', effects: [{ kind: 'D' }] },
  { area: 'COMMUNICATIONS', kindId: 'com-radio-silence', title: 'Подразделение не выходит на связь', effects: [{ kind: 'L' }] },
  { area: 'ENGINEERING_AND_PROTECTION', kindId: 'eng-minefield', title: 'Подрыв на минном поле', effects: [{ kind: 'E', min: 0.01, max: 0.04 }, { kind: 'P', min: 0.001, max: 0.004 }], impact: { incidentKind: 'MINING' } },
  { area: 'ENGINEERING_AND_PROTECTION', kindId: 'eng-bridge-damage', title: 'Повреждена переправа', effects: [{ kind: 'I' }], impact: { incidentKind: 'BRIDGE_DEMOLITION' } },
  { area: 'ENGINEERING_AND_PROTECTION', kindId: 'eng-obstacle', title: 'Заграждение на маршруте', effects: [{ kind: 'F', min: 0.03, max: 0.1 }] },
  { area: 'ENGINEERING_AND_PROTECTION', kindId: 'eng-smoke-cbrn', title: 'Задымление или заражение участка', effects: [{ kind: 'I' }], impact: { incidentKind: 'SMOKE_CBRN' } },
];

const DEFAULT_BOUNDING_BOX = { minLatitude: 49, maxLatitude: 51, minLongitude: 29.5, maxLongitude: 30.5 };

function severityCost(row: CommandEventRow): number {
  let cost = 1;
  for (const effect of row.effects) {
    if (effect.kind === 'I' || effect.kind === 'D' || effect.kind === 'F' || effect.kind === 'A') {
      cost = Math.max(cost, 1);
    } else if (effect.kind === 'P' || effect.kind === 'E') {
      const upper = effect.max ?? 0;
      cost = Math.max(cost, upper <= 0.05 ? 2 : 3);
    } else if (effect.kind === 'L') {
      cost = Math.max(cost, 1);
    }
  }
  return cost;
}

function severityLevel(cost: number): EventTemplate['severity']['level'] {
  if (cost <= 1) return 'LOW';
  if (cost === 2) return 'MODERATE';
  return 'HIGH';
}

function catalogEffect(spec: CommandEventRow['effects'][number]): CatalogEffect {
  const base = {
    type: 'catalog.effect' as const,
    mechanism: 'KSHVI_FLOW_V1',
    reason: 'Учебное последствие потока командования КШВИ.',
  };
  switch (spec.kind) {
    case 'P':
      return { ...base, operation: 'recordPersonnelChange', target: { domain: 'personnel', ref: 'scenario-target' } };
    case 'E':
      return { ...base, operation: 'transitionEquipment', target: { domain: 'equipment', ref: 'scenario-target' } };
    case 'A':
      return { ...base, operation: 'consumeResource', target: { domain: 'resources', ref: 'ammoSalvos' } };
    case 'F':
      return { ...base, operation: 'consumeResource', target: { domain: 'resources', ref: 'fuelKm' } };
    case 'D':
      return { ...base, operation: 'applyCommunicationFailure', target: { domain: 'communications', ref: 'scenario-target' }, parameters: { mode: 'DEGRADED' } };
    case 'L':
      return { ...base, operation: 'applyCommunicationFailure', target: { domain: 'communications', ref: 'scenario-target' }, parameters: { mode: 'LOST' } };
    case 'I':
      return spec.forceContradiction
        ? { ...base, operation: 'recordInformationState', target: { domain: 'information', ref: 'scenario-target' }, parameters: { forceContradiction: true } }
        : { ...base, operation: 'markObservationStale', target: { domain: 'observations', ref: 'scenario-target' } };
    default:
      return { ...base, operation: 'markObservationStale', target: { domain: 'observations', ref: 'scenario-target' } };
  }
}

function eventParameters(row: CommandEventRow): EventParameter[] {
  const parameters: EventParameter[] = [];
  const seen = new Set<string>();
  for (const spec of row.effects) {
    if (spec.kind === 'P' && !seen.has('lossShare')) {
      seen.add('lossShare');
      parameters.push({
        parameterId: 'lossShare',
        title: 'Доля потерь личного состава',
        unit: 'ratio',
        range: { min: spec.min ?? 0, max: spec.max ?? 1 },
      });
    }
    if (spec.kind === 'E' && !seen.has('destroyShare')) {
      seen.add('destroyShare');
      const min = Math.min(...row.effects.filter(item => item.kind === 'E').map(item => item.min ?? 0));
      const max = Math.max(...row.effects.filter(item => item.kind === 'E').map(item => item.max ?? 1));
      parameters.push({ parameterId: 'destroyShare', title: 'Доля уничтоженной техники', unit: 'ratio', range: { min, max } });
    }
    if (spec.kind === 'A' && !seen.has('consumeShareAmmo')) {
      seen.add('consumeShareAmmo');
      parameters.push({ parameterId: 'consumeShare', title: 'Доля расхода боекомплекта', unit: 'ratio', range: { min: spec.min ?? 0, max: spec.max ?? 1 } });
    }
    if (spec.kind === 'F' && !seen.has('consumeShareFuel')) {
      seen.add('consumeShareFuel');
      parameters.push({ parameterId: 'consumeShare', title: 'Доля расхода запаса хода', unit: 'ratio', range: { min: spec.min ?? 0, max: spec.max ?? 1 } });
    }
  }
  return parameters;
}

function buildTemplate(_scenario: CommandScenario, sideId: string, row: CommandEventRow): EventTemplate {
  const cost = severityCost(row);
  return {
    schemaVersion: 1,
    templateId: `command-${sideId}-${row.kindId}`,
    version: 1,
    title: row.title,
    description: row.title,
    category: AREA_EVENT_CATEGORY[row.area],
    learningQuestion: `Как штаб реагирует на событие «${row.title}»?`,
    provenance: {
      type: 'TRAINING_ASSUMPTION',
      statement: COMMAND_FLOW.assumptionId,
      rationale: 'kshvi-flow-events',
      approvedBy: 'Учебное допущение потока КШВИ',
    },
    applicability: {
      scales: ['strategic'],
      stageIds: ['command'],
      sideIds: [sideId],
      geography: {
        areaIds: [row.area],
        boundingBox: DEFAULT_BOUNDING_BOX,
        requiresEnvironmentCoverage: true,
      },
      operationalWindows: [{ startMinute: 0, endMinute: 10_000_000 }],
    },
    preconditions: [],
    parameters: eventParameters(row),
    baseWeight: 1,
    severity: { level: severityLevel(cost), cost },
    limits: {
      cooldownSeconds: COMMAND_FLOW.events.cooldownSeconds,
      maxOccurrences: 1_000_000,
      maxPerStage: 1_000_000,
      mutuallyExclusiveGroupIds: [],
    },
    cascade: { allowedTemplateIds: [], maxDepth: 1, maxEvents: 1 },
    effects: row.effects.map(spec => catalogEffect(spec)),
    observations: [],
    reports: [],
    compensations: [],
  };
}

export function buildCommandEventTemplates(scenario: CommandScenario): readonly EventTemplate[] {
  const sideIds = scenario.sides.map(side => side.sideId);
  const rows = COMMAND_EVENT_ROWS.filter(row => scenario.staffAreas.includes(row.area));
  const templates: EventTemplate[] = [];
  for (const sideId of sideIds) {
    for (const row of rows) {
      templates.push(buildTemplate(scenario, sideId, row));
    }
  }
  return templates;
}

/** Воздействие на местности, которым происходит событие шаблона; null — событие штабное. */
export function autonomousImpactOf(templateId: string): AutonomousImpact | null {
  const row = COMMAND_EVENT_ROWS.find(item => templateId.endsWith(`-${item.kindId}`));
  return row?.impact ?? null;
}

/** Перечень автономных событий проведения для экрана подготовки. */
export const COMMAND_EVENT_KINDS: readonly Readonly<{
  kindId: string; title: string; area: StaffAreaId; category: EventCategory; incidentKind: ScriptedIncidentKind | null;
}>[] = COMMAND_EVENT_ROWS.map(row => ({
  kindId: row.kindId, title: row.title, area: row.area, category: AREA_EVENT_CATEGORY[row.area],
  incidentKind: row.impact?.incidentKind ?? null,
}));
