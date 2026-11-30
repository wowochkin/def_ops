import { projectSky, projectTerrain } from '../modern-war/projection';
import { escalationIntensityAt } from '../time/profile';
import type { AssembledDecision, CommandUnit, Contact, Echelon, OperationState, Report } from '../operation/types';

function stripReport(report: Report) {
  const { isFalse: _removed, ...rest } = report;
  return rest;
}

function visibleContacts(state: OperationState, sideId: string): readonly Contact[] {
  return (state.knowledge[sideId] ?? []).filter(contact => !contact.isFalse);
}

function averageStrengthByEchelon(state: OperationState, sideId: string): ReadonlyMap<Echelon, number> {
  const buckets = new Map<Echelon, number[]>();
  for (const unit of Object.values(state.units)) {
    if (unit.sideId !== sideId) continue;
    const list = buckets.get(unit.echelon) ?? [];
    list.push(unit.personnel.strength);
    buckets.set(unit.echelon, list);
  }
  const out = new Map<Echelon, number>();
  for (const [echelon, strengths] of buckets) {
    out.set(echelon, strengths.reduce((sum, value) => sum + value, 0) / strengths.length);
  }
  return out;
}

function proxyUnit(
  contact: Contact,
  truth: CommandUnit | undefined,
  strengthByEchelon: ReadonlyMap<Echelon, number>,
  observerSideId: string,
): CommandUnit | null {
  const enemySideId = truth?.sideId ?? (contact.unitId.startsWith('b-') || contact.unitId.startsWith('ref-b') ? 'blue' : 'red');
  if (enemySideId === observerSideId) return null;
  const echelon = truth?.echelon ?? 'BRIGADE';
  const strength = Math.round(strengthByEchelon.get(echelon) ?? 1000);
  return {
    id: contact.unitId,
    sideId: enemySideId,
    echelon,
    parentId: null,
    directionId: null,
    name: contact.unitId,
    service: truth?.service ?? 'GROUND',
    position: [...contact.position],
    route: null,
    speedKmh: null,
    personnel: { strength, authorized: strength, killed: 0, wounded: 0 },
    equipment: {},
    stocks: { fuelKm: null, ammoSalvos: null },
    morale: null,
    comms: 'CONNECTED',
    activeDecisionId: null,
    battalions: [],
  };
}

function proxyUnits(state: OperationState, sideId: string): Readonly<Record<string, CommandUnit>> {
  const strengthByEchelon = averageStrengthByEchelon(state, sideId);
  const out: Record<string, CommandUnit> = {};
  const seen = new Set<string>();
  for (const contact of visibleContacts(state, sideId)) {
    if (seen.has(contact.unitId)) continue;
    seen.add(contact.unitId);
    const unit = proxyUnit(contact, state.units[contact.unitId], strengthByEchelon, sideId);
    if (unit) out[unit.id] = unit;
  }
  return out;
}

function ownUnits(state: OperationState, sideId: string, clone: boolean): Readonly<Record<string, CommandUnit>> {
  const out: Record<string, CommandUnit> = {};
  for (const unit of Object.values(state.units)) {
    if (unit.sideId !== sideId) continue;
    out[unit.id] = clone ? structuredClone(unit) : unit;
  }
  return out;
}

function ownDecisions(state: OperationState, sideId: string): OperationState['decisions'] {
  const out: OperationState['decisions'] = {};
  for (const decision of Object.values(state.decisions)) {
    if (decision.sideId !== sideId || decision.status === 'DRAFT') continue;
    out[decision.id] = structuredClone(decision);
  }
  return out;
}

export function buildSideBeliefState(
  state: OperationState,
  sideId: string,
  member = 0,
  options?: Readonly<{ cloneUnits?: boolean }>,
): OperationState {
  const cloneUnits = options?.cloneUnits ?? true;
  const nowMs = Date.parse(state.clock.now);
  const events = state.events.filter(event => event.sideIds.includes(sideId) && Date.parse(event.at) <= nowMs);
  const intensity = escalationIntensityAt(state.scenario.escalation, state.clock.now);
  return {
    schemaVersion: state.schemaVersion,
    sessionId: state.sessionId,
    mode: state.mode,
    scenario: { ...state.scenario, majorEvents: [], escalation: [{ at: state.clock.now, intensity }] },
    status: state.status,
    clock: state.clock,
    units: { ...ownUnits(state, sideId, cloneUnits), ...proxyUnits(state, sideId) },
    terrain: projectTerrain(state, sideId),
    sky: projectSky(state, sideId),
    knowledge: { [sideId]: visibleContacts(state, sideId) },
    reports: {
      [sideId]: (state.reports[sideId] ?? [])
        .filter(report => Date.parse(report.receivedAt) <= nowMs)
        .map(report => stripReport(structuredClone(report))),
    },
    events,
    sections: { [sideId]: [...(state.sections[sideId] ?? [])].map(section => structuredClone(section)) },
    decisions: ownDecisions(state, sideId),
    areaBounds: state.areaBounds,
    areaAssignments: state.areaAssignments,
    rng: { seed: `belief:${state.sessionId}:${sideId}:${member}`, counter: 0 },
    journal: [],
    weather: state.weather,
    environment: state.environment,
    supplyCaps: state.supplyCaps,
    commsJam: state.commsJam,
    flow: state.flow,
    modernWar: state.modernWar,
    morale: state.morale,
    sideControl: state.sideControl,
    agents: state.agents,
  };
}