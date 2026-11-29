import { distanceToLineKm } from '../time/geo';
import type { Contact, OperationState } from '../operation/types';
import { MODERN_WAR } from './coefficients';
import { polylineCrossesPolygon } from './geo';
import type { InfrastructureNode, SkyState, TerrainOverlay, TerrainZone } from './types';

function knownNodeIds(state: OperationState, sideId: string): readonly string[] {
  const nodes = state.terrain.nodes ?? [];
  return nodes.filter(node => node.sideId === sideId || node.kind === 'BRIDGE').map(node => node.id);
}

function zoneVisibility(zone: TerrainZone, sideId: string): 'KNOWN' | 'SUSPECTED' | null {
  const owned = zone.sideId != null && zone.sideId !== '';
  if (zone.public && !owned) return 'KNOWN';
  if (zone.sideId === sideId) return 'KNOWN';
  if (zone.knownBySideIds?.includes(sideId)) return 'KNOWN';
  if (zone.suspectedBySideIds?.includes(sideId)) return 'SUSPECTED';
  return null;
}

function projectZone(zone: TerrainZone, certainty: 'KNOWN' | 'SUSPECTED'): TerrainZone {
  const copy = structuredClone(zone);
  return {
    ...copy,
    certainty,
    knownBySideIds: [],
    suspectedBySideIds: [],
  };
}

function zoneClosesRoutes(zone: TerrainZone): boolean {
  if (zone.impassable) return true;
  return zone.kind === 'MINEFIELD' || zone.kind === 'EXCLUSION';
}

function visibleNode(node: InfrastructureNode, sideId: string, known: ReadonlySet<string>): boolean {
  if (node.sideId === sideId) return true;
  if (node.kind === 'BRIDGE') return true;
  return known.has(node.id);
}

function projectedClosedRouteIds(
  state: OperationState,
  knownZones: readonly TerrainZone[],
  visibleNodes: readonly InfrastructureNode[],
): readonly string[] {
  const truthClosed = state.terrain.closedRouteIds ?? [];
  const routes = state.terrain.routes ?? [];
  const out: string[] = [];

  for (const routeId of truthClosed) {
    const route = routes.find(r => r.id === routeId);
    if (!route) continue;

    let explainable = false;
    for (const zone of knownZones) {
      if (zoneClosesRoutes(zone) && polylineCrossesPolygon(route.points, zone.polygon)) {
        explainable = true;
        break;
      }
    }
    if (!explainable) {
      for (const node of visibleNodes) {
        if (node.kind === 'BRIDGE' && node.status === 'DESTROYED') {
          if (distanceToLineKm(node.position, route.points) <= MODERN_WAR.strikes.nodeRouteSnapKm) {
            explainable = true;
            break;
          }
        }
      }
    }
    if (explainable) out.push(routeId);
  }

  return out;
}

export function projectTerrain(state: OperationState, sideId: string): TerrainOverlay {
  const terrain = state.terrain;
  const zones: TerrainZone[] = [];
  const knownZones: TerrainZone[] = [];

  for (const zone of terrain.zones) {
    const visibility = zoneVisibility(zone, sideId);
    if (!visibility) continue;
    const projected = projectZone(zone, visibility);
    zones.push(projected);
    if (visibility === 'KNOWN') knownZones.push(projected);
  }

  const known = new Set(knownNodeIds(state, sideId));
  const nodes = (terrain.nodes ?? []).filter(node => visibleNode(node, sideId, known)).map(node => structuredClone(node));
  const routes = (terrain.routes ?? []).map(route => structuredClone(route));
  const closedRouteIds = projectedClosedRouteIds(state, knownZones, nodes);

  return { zones, nodes, routes, closedRouteIds };
}

export function projectSky(state: OperationState, sideId: string): SkyState {
  const sky = state.sky;
  return {
    areas: sky.areas.map(area => structuredClone(area)),
    satellitePasses: (sky.satellitePasses ?? []).map(pass => structuredClone(pass)),
    adZones: (sky.adZones ?? []).filter(zone => zone.sideId === sideId).map(zone => structuredClone(zone)),
    raids: (sky.raids ?? [])
      .filter(raid => raid.sideId === sideId || raid.targetSideId === sideId)
      .map(raid => structuredClone(raid)),
    launches: [],
  };
}

export function projectContacts(contacts: readonly Contact[]): readonly Omit<Contact, 'isFalse'>[] {
  return contacts.map(contact => ({
    id: contact.id,
    observerSideId: contact.observerSideId,
    unitId: contact.unitId,
    position: contact.position,
    observedAt: contact.observedAt,
    confidence: contact.confidence,
    source: contact.source,
  }));
}