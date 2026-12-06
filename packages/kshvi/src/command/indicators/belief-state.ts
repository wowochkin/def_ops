import { projectContacts, projectSky, projectTerrain } from '../modern-war/projection';
import type { MajorEventRuntime, ModernWarState, ScriptedIncident } from '../modern-war/types';
import { escalationIntensityAt } from '../time/profile';
import type { CommandUnit, Contact, ContactClass, Echelon, OperationState, Report } from '../operation/types';

function stripReport(report: Report): Report {
  const { isFalse: _removed, ...rest } = report;
  return rest as unknown as Report;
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

function equipmentPerPerson(units: readonly CommandUnit[]): ReadonlyMap<string, number> {
  const ready = new Map<string, number>();
  let strength = 0;
  for (const unit of units) {
    strength += unit.personnel.strength;
    for (const [typeId, holding] of Object.entries(unit.equipment)) ready.set(typeId, (ready.get(typeId) ?? 0) + holding.ready);
  }
  const out = new Map<string, number>();
  if (strength <= 0) return out;
  for (const [typeId, total] of ready) out.set(typeId, total / strength);
  return out;
}

function equipmentDensityByEchelon(state: OperationState, sideId: string): (echelon: Echelon) => ReadonlyMap<string, number> {
  const own = Object.values(state.units).filter(unit => unit.sideId === sideId);
  const ground = equipmentPerPerson(own.filter(unit => unit.service === 'GROUND'));
  const cache = new Map<Echelon, ReadonlyMap<string, number>>();
  return echelon => {
    const cached = cache.get(echelon);
    if (cached) return cached;
    const sameEchelon = own.filter(unit => unit.echelon === echelon);
    const density = sameEchelon.length > 0 ? equipmentPerPerson(sameEchelon) : ground;
    cache.set(echelon, density);
    return density;
  };
}

type SeenContact = ReturnType<typeof projectContacts>[number];

// Звено и род войск заместителя — по тому, каким сторона видит контакт; истинная часть не читается.
const PROXY_SERVICE: Readonly<Record<ContactClass, CommandUnit['service']>> = {
  COMMAND_POST: 'SIGNALS',
  SUPPLY: 'LOGISTICS',
  COMBAT: 'GROUND',
  UNKNOWN: 'GROUND',
};

function proxyUnit(
  contact: SeenContact,
  enemySideId: string,
  strengthByEchelon: ReadonlyMap<Echelon, number>,
  densityOf: (echelon: Echelon) => ReadonlyMap<string, number>,
): CommandUnit {
  const echelon: Echelon = 'BRIGADE';
  const strength = Math.round(strengthByEchelon.get(echelon) ?? 1000);
  // Оценка техники противника — по своему штату того же звена, как и численность.
  const equipment: Record<string, CommandUnit['equipment'][string]> = {};
  for (const [typeId, perPerson] of densityOf(echelon)) equipment[typeId] = { ready: perPerson * strength, damaged: 0, destroyed: 0 };
  return {
    id: contact.unitId,
    sideId: enemySideId,
    echelon,
    parentId: null,
    directionId: null,
    name: contact.unitId,
    service: PROXY_SERVICE[contact.observedClass ?? 'UNKNOWN'],
    position: [...contact.position],
    route: null,
    speedKmh: null,
    personnel: { strength, authorized: strength, killed: 0, wounded: 0 },
    equipment,
    stocks: { fuelKm: null, ammoSalvos: null },
    morale: null,
    comms: 'CONNECTED',
    activeDecisionId: null,
    battalions: [],
  };
}

/** Что сторона видит о противнике: контакты проекции, ложные (демонстрации) — наравне с настоящими. */
export function seenContacts(state: OperationState, sideId: string): readonly SeenContact[] {
  return projectContacts(state.knowledge[sideId] ?? []);
}

function enemySideOf(state: OperationState, sideId: string): string {
  return state.scenario.sides.find(side => side.sideId !== sideId)?.sideId ?? `not:${sideId}`;
}

function proxyUnits(state: OperationState, sideId: string): Readonly<Record<string, CommandUnit>> {
  const strengthByEchelon = averageStrengthByEchelon(state, sideId);
  const densityOf = equipmentDensityByEchelon(state, sideId);
  const enemySideId = enemySideOf(state, sideId);
  const out: Record<string, CommandUnit> = {};
  for (const contact of seenContacts(state, sideId)) {
    if (out[contact.unitId]) continue;
    // Двойник своей части (РЭБ) несёт её unitId: своя часть остаётся своей.
    if (state.units[contact.unitId]?.sideId === sideId) continue;
    out[contact.unitId] = proxyUnit(contact, enemySideId, strengthByEchelon, densityOf);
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

function alreadyHappened(at: string | null, firedAt: string | null, nowMs: number): boolean {
  if (firedAt === null) return false;
  const firedMs = Date.parse(firedAt);
  if (!Number.isFinite(firedMs) || firedMs > nowMs) return false;
  if (at === null) return true;
  const atMs = Date.parse(at);
  return Number.isFinite(atMs) && atMs <= nowMs;
}

function visibleScripted(item: ScriptedIncident, nowMs: number): boolean {
  return alreadyHappened(item.at, item.firedAt, nowMs);
}

function visibleMajor(item: MajorEventRuntime, nowMs: number): boolean {
  return alreadyHappened(item.fireAt, item.firedAt, nowMs);
}

function beliefModernWar(state: OperationState, sideId: string, nowMs: number): OperationState['modernWar'] {
  const war = state.modernWar;
  if (!war) return undefined;
  const own = war.sides[sideId];
  const visible: ModernWarState = {
    ...structuredClone(war),
    sides: own ? { [sideId]: structuredClone(own) } : {},
    sorties: war.sorties.filter(item => item.sideId === sideId).map(item => structuredClone(item)),
    sabotage: war.sabotage.filter(item => item.sideId === sideId).map(item => structuredClone(item)),
    scripted: war.scripted.filter(item => visibleScripted(item, nowMs)).map(item => structuredClone(item)),
    majorEvents: war.majorEvents.filter(item => visibleMajor(item, nowMs)).map(item => structuredClone(item)),
  };
  return visible;
}

function ownDecisions(state: OperationState, sideId: string): OperationState['decisions'] {
  const out: Record<string, OperationState['decisions'][string]> = {};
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
    modernWar: beliefModernWar(state, sideId, nowMs),
    morale: state.morale,
    sideControl: state.sideControl,
    agents: state.agents,
    ...(state.weaponCatalog ? { weaponCatalog: state.weaponCatalog } : {}),
    ...(state.potentialStart ? { potentialStart: state.potentialStart } : {}),
  };
}