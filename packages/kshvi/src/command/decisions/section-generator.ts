import { STAFF_AREA_LABELS, type StaffAreaId } from '../command-scenario';
import type { CommandUnit, OperationEvent, OperationState } from '../operation/types';
import { resourcePool } from './bounds';
import type { AssembledDecision, DecisionSection, SectionScope } from './types';
import { STANDING_DECISION_USER } from './types';

export function sectionId(sideId: string, kind: 'dir' | 'area' | 'event' | 'junction', key: string): string {
  return `sec:${sideId}:${kind}:${key}`;
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

export function standingDecisionId(sideId: string, directionId: string): string {
  return `dec:${sideId}:standing:${directionId}`;
}

function unitsOnDirection(state: OperationState, sideId: string, directionId: string): readonly CommandUnit[] {
  return Object.values(state.units).filter(unit => unit.sideId === sideId && unit.directionId === directionId);
}

function directionSituation(state: OperationState, sideId: string, directionId: string): DecisionSection['situation'] {
  const units = unitsOnDirection(state, sideId, directionId);
  const withoutComms = units.filter(unit => unit.comms !== 'CONNECTED').length;
  let complement: number | null = null;
  if (units.length > 0) {
    const shares = units.map(unit => unit.personnel.strength / unit.personnel.authorized);
    complement = Math.round((shares.reduce((sum, row) => sum + row, 0) / shares.length) * 1000) / 10;
  }
  const objectives = state.scenario.objectives
    .filter(item => item.sideId === sideId && item.directionId === directionId)
    .map(item => item.deadlineAt)
    .sort();
  const taskDeadline = objectives[0] ?? null;
  return [
    { label: 'Частей на направлении', value: units.length, unit: 'ед.' },
    { label: 'Укомплектованность', value: complement, unit: '%' },
    { label: 'Частей без связи', value: withoutComms, unit: 'ед.' },
    { label: 'Срок задачи', value: taskDeadline, unit: null },
  ];
}

function averageKnownFuel(state: OperationState, sideId: string): number | null {
  const known = Object.values(state.units)
    .filter(unit => unit.sideId === sideId)
    .map(unit => unit.stocks.fuelKm)
    .filter((value): value is number => value !== null);
  if (known.length === 0) return null;
  return Math.round((known.reduce((sum, row) => sum + row, 0) / known.length) * 10) / 10;
}

function openEventSectionCount(state: OperationState, sideId: string): number {
  return (state.sections[sideId] ?? []).filter(item => item.kind === 'EVENT' && item.status === 'OPEN').length;
}

function areaSituation(state: OperationState, sideId: string, area: StaffAreaId): DecisionSection['situation'] {
  switch (area) {
    case 'FIRES':
      return [
        { label: 'Ракетный запас', value: resourcePool(state, sideId, 'MISSILES'), unit: 'залп' },
        { label: 'Артиллерийский запас', value: resourcePool(state, sideId, 'AMMO_SALVOS'), unit: 'залп' },
      ];
    case 'AIR_AND_AIR_DEFENSE':
      return [{ label: 'Вылетов в запасе', value: resourcePool(state, sideId, 'SORTIES'), unit: 'вылет' }];
    case 'DRONES_AND_EW':
      return [{ label: 'Беспилотников в строю', value: resourcePool(state, sideId, 'DRONES'), unit: 'ед.' }];
    case 'LOGISTICS':
      return [{ label: 'Запас хода', value: averageKnownFuel(state, sideId), unit: 'км' }];
    case 'INTELLIGENCE': {
      const count = (state.reports[sideId] ?? []).filter(report => report.contradictsReportId !== null).length;
      return [{ label: 'Донесений без подтверждения', value: count, unit: 'ед.' }];
    }
    case 'COMMUNICATIONS': {
      const lost = Object.values(state.units).filter(unit => unit.sideId === sideId && unit.comms !== 'CONNECTED').length;
      return [{ label: 'Частей без связи', value: lost, unit: 'ед.' }];
    }
    case 'ENGINEERING_AND_PROTECTION':
      return [{ label: 'Открытых секций событий', value: openEventSectionCount(state, sideId), unit: 'ед.' }];
    default:
      return [];
  }
}

export function effectiveStandingDeadline(state: OperationState): string {
  const step = state.scenario.time.checkpointEveryOperationalMinutes;
  let at = state.clock.nextCheckpointAt;
  const nowMs = Date.parse(state.clock.now);
  while (Date.parse(at) <= nowMs) {
    at = addMinutes(at, step);
  }
  return at;
}

export function buildDirectionSection(
  state: OperationState,
  sideId: string,
  direction: { id: string; name: string },
  existing: DecisionSection | null,
): { section: DecisionSection; decision: AssembledDecision } {
  const id = sectionId(sideId, 'dir', direction.id);
  const scope: SectionScope = { unitIds: unitsOnDirection(state, sideId, direction.id).map(unit => unit.id), nodeId: null };
  const decisionId = standingDecisionId(sideId, direction.id);
  const existingActive = existing?.activeDecisionId;
  const activeDecisionId = existingActive && existingActive !== decisionId
    && state.decisions[existingActive]?.status === 'EXECUTING'
    ? existingActive
    : decisionId;
  const decision: AssembledDecision = {
    id: decisionId,
    sideId,
    sectionId: id,
    actionTypeId: 'attack',
    unitIds: scope.unitIds,
    geometry: null,
    startAt: state.clock.startAt,
    resourceAmount: null,
    assembledBy: { userId: STANDING_DECISION_USER, role: 'AGENT', area: 'DIRECTIONS' },
    status: 'EXECUTING',
    forecast: null,
    feasibility: [],
    conflictsWith: [],
    escalationReasons: [],
    acceptedBy: null,
  };
  const decisionIds = existing?.decisionIds?.length
    ? [...new Set([...existing.decisionIds, decisionId])]
  : [decisionId];
  const section: DecisionSection = {
    id,
    sideId,
    area: 'DIRECTIONS',
    directionId: direction.id,
    title: `Направление «${direction.name}»`,
    activeDecisionId,
    situation: directionSituation(state, sideId, direction.id),
    deadlineAt: effectiveStandingDeadline(state),
    irreversibleAt: null,
    decisionIds,
    status: existing?.status === 'DEAD' || existing?.status === 'DECIDED' ? existing.status : 'OPEN',
    decider: 'OFFICER',
    urgency: 0,
    kind: 'STANDING',
    scope,
    closedReason: existing?.closedReason ?? null,
  };
  return { section, decision };
}

export function buildAreaSection(
  state: OperationState,
  sideId: string,
  area: StaffAreaId,
  existing: DecisionSection | null,
): DecisionSection {
  const id = sectionId(sideId, 'area', area);
  return {
    id,
    sideId,
    area,
    directionId: null,
    title: STAFF_AREA_LABELS[area],
    activeDecisionId: existing?.activeDecisionId ?? null,
    situation: areaSituation(state, sideId, area),
    deadlineAt: effectiveStandingDeadline(state),
    irreversibleAt: null,
    decisionIds: existing?.decisionIds ?? [],
    status: existing?.status === 'DEAD' || existing?.status === 'DECIDED' ? existing.status : 'OPEN',
    decider: 'OFFICER',
    urgency: 0,
    kind: 'STANDING',
    scope: { unitIds: [], nodeId: null },
    closedReason: existing?.closedReason ?? null,
  };
}

export function buildEventSection(
  _state: OperationState,
  sideId: string,
  event: OperationEvent,
  hint: Readonly<{
    area: StaffAreaId;
    directionId: string | null;
    title: string;
    deadlineAfterMinutes: number;
    irreversibleAfterMinutes: number | null;
  }>,
): DecisionSection {
  const id = sectionId(sideId, 'event', event.id);
  const affected = (event.payload.affectedUnitIds as readonly string[] | undefined) ?? event.affectedUnitIds ?? [];
  const nodeId = (event.payload.nodeId as string | undefined) ?? null;
  return {
    id,
    sideId,
    area: hint.area,
    directionId: hint.directionId,
    title: hint.title,
    activeDecisionId: null,
    situation: [],
    deadlineAt: addMinutes(event.at, hint.deadlineAfterMinutes),
    irreversibleAt: hint.irreversibleAfterMinutes === null ? null : addMinutes(event.at, hint.irreversibleAfterMinutes),
    decisionIds: [],
    status: 'OPEN',
    decider: 'OFFICER',
    urgency: 0,
    kind: 'EVENT',
    scope: { unitIds: [...affected], nodeId },
    closedReason: null,
  };
}