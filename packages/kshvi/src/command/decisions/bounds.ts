import type { StaffAreaId } from '../command-scenario';
import type { CommandUnit, OperationState } from '../operation/types';
import { actionTypeById, actionTypesOfArea, AREA_SERVICES } from './action-types';
import { DECISION_RULES } from './rules';
import type { ActionType, AreaBounds, AssembledDecision, DecisionSection, FeasibilityIssue } from './types';

const RESERVED_STATUSES = new Set<AssembledDecision['status']>(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);

function findSection(state: OperationState, sectionId: string): DecisionSection | null {
  for (const rows of Object.values(state.sections)) {
    const match = rows.find(section => section.id === sectionId);
    if (match) return match;
  }
  return null;
}

export function defaultAreaBounds(sideId: string, area: StaffAreaId): AreaBounds {
  const { maxUnitShare, maxResourceShare, maxHorizonMinutes } = DECISION_RULES.bounds;
  return {
    sideId,
    area,
    maxUnitShare,
    maxResourceShare,
    maxHorizonMinutes,
    allowedActionTypeIds: actionTypesOfArea(area).map(item => item.id),
  };
}

export function getAreaBounds(state: OperationState, sideId: string, area: StaffAreaId): AreaBounds {
  const recorded = (state.areaBounds[sideId] ?? []).find(item => item.area === area);
  return recorded ?? defaultAreaBounds(sideId, area);
}

function unitsForPool(
  state: OperationState,
  sideId: string,
  area: StaffAreaId,
  directionId: string | null,
): readonly CommandUnit[] {
  const services = new Set(AREA_SERVICES[area]);
  return Object.values(state.units).filter(unit => {
    if (unit.sideId !== sideId || !services.has(unit.service)) return false;
    if (area === 'DIRECTIONS' && unit.directionId !== directionId) return false;
    return unit.personnel.strength > 0;
  });
}

export function resourcePool(
  state: OperationState,
  sideId: string,
  resource: NonNullable<ActionType['resource']>,
): number {
  const units = Object.values(state.units).filter(unit => unit.sideId === sideId);
  switch (resource) {
    case 'MISSILES':
      return units
        .filter(unit => unit.service === 'MISSILE')
        .reduce((sum, unit) => sum + (unit.stocks.ammoSalvos ?? 0), 0);
    case 'AMMO_SALVOS':
      return units
        .filter(unit => unit.service === 'ARTILLERY')
        .reduce((sum, unit) => sum + (unit.stocks.ammoSalvos ?? 0), 0);
    case 'SORTIES':
      return units
        .filter(unit => unit.service === 'AIR')
        .reduce((sum, unit) => {
          const ready = Object.values(unit.equipment).reduce((n, row) => n + row.ready, 0);
          return sum + ready * DECISION_RULES.pools.sortiesPerReadyAircraft;
        }, 0);
    case 'DRONES':
      return units
        .filter(unit => unit.service === 'DRONES')
        .reduce((sum, unit) => sum + Object.values(unit.equipment).reduce((n, row) => n + row.ready, 0), 0);
    case 'SUPPLY_TONS':
      return units
        .filter(unit => unit.service === 'LOGISTICS')
        .reduce((sum, unit) => {
          const ready = Object.values(unit.equipment).reduce((n, row) => n + row.ready, 0);
          return sum + ready * DECISION_RULES.pools.tonsPerReadyTruck;
        }, 0);
    default:
      return 0;
  }
}

export function resourceAvailable(
  state: OperationState,
  sideId: string,
  resource: NonNullable<ActionType['resource']>,
  excludeDecisionId?: string,
): number {
  const pool = resourcePool(state, sideId, resource);
  let reserved = 0;
  for (const decision of Object.values(state.decisions)) {
    if (decision.sideId !== sideId || !RESERVED_STATUSES.has(decision.status)) continue;
    if (excludeDecisionId && decision.id === excludeDecisionId) continue;
    const action = actionTypeById(decision.actionTypeId);
    if (!action || action.resource !== resource) continue;
    reserved += decision.resourceAmount ?? 0;
  }
  return pool - reserved;
}

export function boundsIssues(state: OperationState, decision: AssembledDecision): readonly FeasibilityIssue[] {
  const section = findSection(state, decision.sectionId);
  if (!section) return [];
  const bounds = getAreaBounds(state, decision.sideId, section.area);
  const issues: FeasibilityIssue[] = [];
  const action = actionTypeById(decision.actionTypeId);

  if (!bounds.allowedActionTypeIds.includes(decision.actionTypeId)) {
    issues.push({ code: 'OUT_OF_BOUNDS', text: 'Тип решения не разрешён для области штаба' });
  }

  const poolUnits = unitsForPool(state, decision.sideId, section.area, section.directionId);
  if (poolUnits.length > 0) {
    const share = decision.unitIds.length / poolUnits.length;
    if (share > bounds.maxUnitShare) {
      issues.push({ code: 'OUT_OF_BOUNDS', text: 'Доля сил превышает допустимый предел области' });
    }
  }

  if (action?.resource && decision.resourceAmount !== null && decision.resourceAmount > 0) {
    const pool = resourcePool(state, decision.sideId, action.resource);
    if (pool > 0) {
      const share = decision.resourceAmount / pool;
      if (share > bounds.maxResourceShare) {
        issues.push({ code: 'OUT_OF_BOUNDS', text: `Доля ресурса «${action.resource}» превышает допустимый предел` });
      }
    } else if (decision.resourceAmount > 0) {
      issues.push({ code: 'OUT_OF_BOUNDS', text: `Доля ресурса «${action.resource}» превышает допустимый предел` });
    }
  }

  if (decision.forecast && decision.forecast.durationMinutes > bounds.maxHorizonMinutes) {
    issues.push({ code: 'OUT_OF_BOUNDS', text: 'Горизонт решения превышает допустимый предел области' });
  }

  return issues;
}