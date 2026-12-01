import { distanceKm } from '../operation/geo';
import type { CommandUnit, OperationState, StepContext } from '../operation/types';
import { MODERN_WAR } from './coefficients';
import { circlePolygon } from './geo';
import { closedRoutesFor } from './mines';
import { damageUnit, destroyNode, emitPhenomenon } from './phenomenon';
import { ensureModernWar } from './seed';
import type { InfrastructureNode, SkyArea, ScriptedIncident, ScriptedIncidentKind, TerrainZone } from './types';

export const SCRIPTED_SWARM_AREA_DURATION_MINUTES = 90;

export const SCRIPTED_INCIDENT_KINDS: readonly ScriptedIncidentKind[] = [
  'ARTILLERY_STRIKE',
  'MINING',
  'DRONE_SWARM',
  'BRIDGE_DEMOLITION',
  'MISSILE_STRIKE',
  'EW_JAMMING',
  'SABOTAGE_AMBUSH',
  'SMOKE_CBRN',
];

function signSideId(state: OperationState, hitSideIds: readonly string[]): string {
  const sides = state.scenario.sides.map(side => side.sideId).sort((a, b) => a.localeCompare(b, 'ru'));
  return sides.find(sideId => !hitSideIds.includes(sideId)) ?? sides[0]!;
}

function markIncidentFired(state: OperationState, incidentId: string, at: string): OperationState {
  const scripted = state.modernWar!.scripted.map(row => (row.id === incidentId ? { ...row, firedAt: at } : row));
  return { ...state, modernWar: { ...state.modernWar!, scripted } };
}

function emitScripted(
  state: OperationState,
  ctx: StepContext,
  incident: ScriptedIncident,
  extra?: Partial<{
    affectedUnitIds: readonly string[];
    nodeIds: readonly string[];
    zoneIds: readonly string[];
  }>,
): OperationState {
  return ensureModernWar(
    emitPhenomenon(state, ctx, {
      id: `scripted:${incident.id}:${state.clock.tick}`,
      kind: 'SCRIPTED_INCIDENT',
      at: state.clock.now,
      sideIds: [...incident.hitSideIds],
      title: 'Тактическая вводная подготовки',
      affectedUnitIds: extra?.affectedUnitIds ?? [],
      nodeIds: extra?.nodeIds ?? [],
      zoneIds: extra?.zoneIds ?? [],
      indicatorIds: [],
      effects: [],
      details: { incidentKind: incident.incidentKind },
    }),
  );
}

function applyArtilleryStrike(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const radius = MODERN_WAR.fires.targetRadiusKm * 3;
  const share = MODERN_WAR.fires.salvoEquipmentShare * 4 * incident.severity;
  const hit = new Set(incident.hitSideIds);
  const targets = Object.values(state.units)
    .filter(unit => hit.has(unit.sideId) && unit.personnel.strength > 0 && distanceKm(incident.point, unit.position) <= radius)
    .sort((a, b) => a.id.localeCompare(b.id, 'ru'));
  if (targets.length === 0) return emitScripted(state, ctx, incident);
  let working = state;
  const affectedUnitIds: string[] = [];
  for (const target of targets) {
    const { unit } = damageUnit(working.units[target.id] ?? target, { equipment: share, personnel: 0 });
    working = { ...working, units: { ...working.units, [unit.id]: unit } };
    affectedUnitIds.push(unit.id);
  }
  return emitScripted(working, ctx, incident, { affectedUnitIds });
}

function applyMining(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const ownerId = signSideId(state, incident.hitSideIds);
  const radius = MODERN_WAR.mines.remoteRadiusKm * incident.severity;
  const zoneId = `scripted-mine:${incident.id}`;
  const zone: TerrainZone = {
    id: zoneId,
    kind: 'MINEFIELD',
    polygon: circlePolygon(incident.point, radius),
    speedFactor: 1,
    since: state.clock.now,
    until: incident.zoneMinutes ? new Date(Date.parse(state.clock.now) + incident.zoneMinutes * 60_000).toISOString() : null,
    intensity: 1,
    public: false,
    knownBySideIds: [ownerId],
    suspectedBySideIds: [],
    sideId: ownerId,
    sourceEventId: incident.id,
    title: null,
  };
  const closedAdd = incident.blocksRoute ? closedRoutesFor(state, zone) : [];
  const closedRouteIds = [...new Set([...(state.terrain.closedRouteIds ?? []), ...closedAdd])].sort((a, b) =>
    a.localeCompare(b, 'ru'),
  );
  const working: OperationState = {
    ...state,
    terrain: {
      ...state.terrain,
      zones: [...(state.terrain.zones ?? []), zone],
      closedRouteIds,
    },
  };
  return emitScripted(working, ctx, incident, { zoneIds: [zoneId] });
}

function applyDroneSwarm(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const ownerId = signSideId(state, incident.hitSideIds);
  const areaId = `swarm:${incident.id}`;
  const baseDensity = state.sky.areas.find(a => a.id === areaId)?.baseDensity ?? 'LOW';
  const area: SkyArea = {
    id: areaId,
    sideId: ownerId,
    markerId: null,
    polygon: circlePolygon(incident.point, MODERN_WAR.sky.pointMarkerRadiusKm),
    density: 'SATURATED',
    baseDensity,
    changedAt: state.clock.now,
    weather: null,
  };
  const areas = [...state.sky.areas.filter(a => a.id !== areaId), area];
  return emitScripted({ ...state, sky: { ...state.sky, areas } }, ctx, incident);
}

function nearestNode(
  state: OperationState,
  point: readonly [number, number],
  kinds: readonly InfrastructureNode['kind'][],
  sideIds: readonly string[] | null,
  maxKm: number,
): InfrastructureNode | null {
  const nodes = (state.terrain.nodes ?? [])
    .filter(node => node.status === 'INTACT' && kinds.includes(node.kind))
    .filter(node => sideIds === null || (node.sideId !== null && sideIds.includes(node.sideId)))
    .filter(node => distanceKm(point, node.position) <= maxKm)
    .sort((a, b) => {
      const da = distanceKm(point, a.position);
      const db = distanceKm(point, b.position);
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id, 'ru');
    });
  return nodes[0] ?? null;
}

function applyBridgeDemolition(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const snap = MODERN_WAR.strikes.nodeSnapKm * 2;
  const node = nearestNode(state, incident.point, ['BRIDGE'], null, snap);
  if (!node) return emitScripted(state, ctx, incident);
  const destroyed = destroyNode(state, node.id, incident.id, state.clock.now);
  return emitScripted(destroyed.state, ctx, incident, { nodeIds: [node.id] });
}

function applyMissileStrike(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const snap = MODERN_WAR.strikes.nodeSnapKm * 2;
  const node = nearestNode(state, incident.point, ['COMMAND_POST', 'DEPOT'], incident.hitSideIds, snap);
  if (!node) return emitScripted(state, ctx, incident);
  const destroyed = destroyNode(state, node.id, incident.id, state.clock.now);
  return emitScripted(destroyed.state, ctx, incident, { nodeIds: [node.id] });
}

function applyEwJamming(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const ownerId = signSideId(state, incident.hitSideIds);
  const now = state.clock.now;
  const until = new Date(Date.parse(now) + MODERN_WAR.ew.zoneDurationMinutes * 60_000).toISOString();
  const deployKey = `scripted-ew:${incident.id}`;
  const base = {
    polygon: circlePolygon(incident.point, MODERN_WAR.ew.zoneRadiusKm),
    speedFactor: 1,
    since: now,
    until,
    intensity: MODERN_WAR.ew.zoneIntensity,
    public: false,
    knownBySideIds: [ownerId] as string[],
    suspectedBySideIds: [] as string[],
    sideId: ownerId,
    sourceEventId: incident.id,
    title: null,
  };
  const zones: TerrainZone[] = [
    { ...base, id: `${deployKey}:comms`, kind: 'EW_COMMS' },
    { ...base, id: `${deployKey}:gnss`, kind: 'EW_GNSS' },
  ];
  const working: OperationState = {
    ...state,
    terrain: { ...state.terrain, zones: [...(state.terrain.zones ?? []), ...zones] },
  };
  return emitScripted(working, ctx, incident, { zoneIds: zones.map(z => z.id) });
}

function nearestLogistics(
  state: OperationState,
  point: readonly [number, number],
  hitSideIds: readonly string[],
  maxKm: number,
): CommandUnit | null {
  const hit = new Set(hitSideIds);
  const units = Object.values(state.units)
    .filter(unit => hit.has(unit.sideId) && unit.service === 'LOGISTICS' && unit.personnel.strength > 0)
    .filter(unit => distanceKm(point, unit.position) <= maxKm)
    .sort((a, b) => {
      const da = distanceKm(point, a.position);
      const db = distanceKm(point, b.position);
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id, 'ru');
    });
  return units[0] ?? null;
}

function applySabotageAmbush(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const unit = nearestLogistics(state, incident.point, incident.hitSideIds, 5);
  if (!unit) return emitScripted(state, ctx, incident);
  const share = 1 - MODERN_WAR.sabotage.supplyLossShare * incident.severity;
  const next: CommandUnit = {
    ...unit,
    stocks: {
      fuelKm: unit.stocks.fuelKm === null ? null : unit.stocks.fuelKm * share,
      ammoSalvos: unit.stocks.ammoSalvos === null ? null : unit.stocks.ammoSalvos * share,
    },
  };
  const working = { ...state, units: { ...state.units, [unit.id]: next } };
  return emitScripted(working, ctx, incident, { affectedUnitIds: [unit.id] });
}

function applySmokeCbrn(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  const now = state.clock.now;
  const until = new Date(Date.parse(now) + 12 * 60 * 60_000).toISOString();
  const zoneId = `scripted-cbrn:${incident.id}`;
  const zone: TerrainZone = {
    id: zoneId,
    kind: 'CONTAMINATION',
    polygon: circlePolygon(incident.point, 5 * incident.severity),
    speedFactor: 1,
    since: now,
    until,
    intensity: 1,
    public: true,
    knownBySideIds: [],
    suspectedBySideIds: [],
    sideId: null,
    sourceEventId: incident.id,
    title: null,
  };
  const working: OperationState = {
    ...state,
    terrain: { ...state.terrain, zones: [...(state.terrain.zones ?? []), zone] },
  };
  return emitScripted(working, ctx, incident, { zoneIds: [zoneId] });
}

export function applyScriptedIncident(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState {
  let working = state;
  switch (incident.incidentKind) {
    case 'ARTILLERY_STRIKE':
      working = applyArtilleryStrike(working, ctx, incident);
      break;
    case 'MINING':
      working = applyMining(working, ctx, incident);
      break;
    case 'DRONE_SWARM':
      working = applyDroneSwarm(working, ctx, incident);
      break;
    case 'BRIDGE_DEMOLITION':
      working = applyBridgeDemolition(working, ctx, incident);
      break;
    case 'MISSILE_STRIKE':
      working = applyMissileStrike(working, ctx, incident);
      break;
    case 'EW_JAMMING':
      working = applyEwJamming(working, ctx, incident);
      break;
    case 'SABOTAGE_AMBUSH':
      working = applySabotageAmbush(working, ctx, incident);
      break;
    case 'SMOKE_CBRN':
      working = applySmokeCbrn(working, ctx, incident);
      break;
    default:
      working = emitScripted(working, ctx, incident);
      break;
  }
  return markIncidentFired(working, incident.id, working.clock.now);
}

function fireDueScriptedIncidents(state: OperationState, ctx: StepContext): OperationState {
  const nowMs = Date.parse(state.clock.now);
  let working = state;
  for (const incident of working.modernWar!.scripted) {
    if (incident.firedAt !== null) continue;
    if (nowMs < Date.parse(incident.at)) continue;
    working = applyScriptedIncident(working, ctx, incident);
  }
  return working;
}

export function stepScriptedIncidents(state: OperationState, ctx: StepContext): OperationState {
  return fireDueScriptedIncidents(ensureModernWar(state), ctx);
}