import { canonicalHash } from '../../../../kshvi-events/src/scheduler/weighted-choice';
import type { StaffAreaId } from '../command-scenario';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import type { ScriptedIncident, ScriptedIncidentKind } from '../modern-war/types';
import { COMMAND_FLOW } from './coefficients';
import { pickEventUnit } from './event-apply';
import type { AutonomousImpact } from './event-templates';

function pick<T>(items: readonly T[], eventId: string, salt: string): T | null {
  if (items.length === 0) return null;
  const index = Number.parseInt(canonicalHash(`${eventId}:${salt}`).slice(0, 8), 16) % items.length;
  return items[index] ?? null;
}

function aliveUnit(state: OperationState, sideId: string, area: StaffAreaId, eventId: string): CommandUnit | null {
  const own = pickEventUnit(state, sideId, area, eventId);
  if (own && own.personnel.strength > 0) return own;
  const ground = pickEventUnit(state, sideId, 'DIRECTIONS', eventId);
  return ground && ground.personnel.strength > 0 ? ground : null;
}

function intactNodes(state: OperationState, kinds: readonly string[], sideId: string | null) {
  return (state.terrain.nodes ?? [])
    .filter(node => node.status === 'INTACT' && kinds.includes(node.kind) && (sideId === null || node.sideId === sideId))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Маршруты, у середины которых ближайшее подразделение принадлежит стороне: её пути подвоза. */
function sideRoutes(state: OperationState, sideId: string) {
  const units = Object.values(state.units).filter(unit => unit.personnel.strength > 0);
  const closed = new Set(state.terrain.closedRouteIds ?? []);
  return (state.terrain.routes ?? [])
    .filter(route => route.points.length >= 2 && !closed.has(route.id))
    .filter(route => {
      const middle = route.points[Math.floor(route.points.length / 2)]!;
      let nearest: CommandUnit | null = null;
      let best = Infinity;
      for (const unit of units) {
        const distance = distanceKm(middle, unit.position);
        if (distance < best || (distance === best && nearest !== null && unit.id.localeCompare(nearest.id) < 0)) {
          best = distance;
          nearest = unit;
        }
      }
      return nearest?.sideId === sideId;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

function impactPoint(
  state: OperationState,
  sideId: string,
  area: StaffAreaId,
  impact: AutonomousImpact,
  eventId: string,
): LonLat | null {
  const kind: ScriptedIncidentKind = impact.incidentKind;
  if (kind === 'MISSILE_STRIKE') {
    const node = pick(intactNodes(state, impact.nodeKinds ?? ['COMMAND_POST', 'DEPOT'], sideId), eventId, 'node');
    return node ? node.position : null;
  }
  if (kind === 'BRIDGE_DEMOLITION') {
    const node = pick(intactNodes(state, ['BRIDGE'], null), eventId, 'node');
    return node ? node.position : null;
  }
  if (kind === 'MINING' && impact.blocksRoute) {
    const route = pick(sideRoutes(state, sideId), eventId, 'route');
    if (!route) return null;
    const inner = route.points.length > 2 ? route.points.slice(1, -1) : route.points;
    return pick(inner, eventId, 'vertex');
  }
  if (kind === 'SABOTAGE_AMBUSH') {
    const supply = pickEventUnit(state, sideId, 'LOGISTICS', eventId);
    return supply && supply.personnel.strength > 0 ? supply.position : null;
  }
  if (kind === 'EW_JAMMING') {
    const post = pick(intactNodes(state, ['COMMAND_POST'], sideId), eventId, 'node');
    if (post) return post.position;
  }
  return aliveUnit(state, sideId, area, eventId)?.position ?? null;
}

function severityOf(eventId: string): number {
  const fraction = Number.parseInt(canonicalHash(`${eventId}:severity`).slice(0, 8), 16) / 0xffffffff;
  if (fraction < 0.5) return 0.4;
  if (fraction < 0.85) return 0.7;
  return 1;
}

/**
 * Автономное воздействие на местности: та же запись, что у тактической вводной руководителя.
 * Цель берётся из обстановки; нет подходящей цели — возвращается null и событие остаётся штабным.
 */
export function autonomousIncident(
  state: OperationState,
  input: Readonly<{ eventId: string; sideId: string; area: StaffAreaId; impact: AutonomousImpact; at: string }>,
): ScriptedIncident | null {
  if (!state.modernWar) return null;
  // Тяжёлые воздействия не идут подряд: пока не истёк перерыв для вида и стороны, событие остаётся штабным.
  const atMs = Date.parse(input.at);
  const cooldownMs = COMMAND_FLOW.impacts.cooldownHours[input.impact.incidentKind] * 3_600_000;
  const recent = state.modernWar.scripted.some(item => item.autonomous === true
    && item.incidentKind === input.impact.incidentKind && item.hitSideIds.includes(input.sideId)
    && atMs - Date.parse(item.at) < cooldownMs);
  if (recent) return null;
  const point = impactPoint(state, input.sideId, input.area, input.impact, input.eventId);
  if (!point) return null;
  return {
    id: input.eventId,
    incidentKind: input.impact.incidentKind,
    at: input.at,
    point: [point[0], point[1]],
    hitSideIds: [input.sideId],
    severity: severityOf(input.eventId),
    blocksRoute: input.impact.blocksRoute === true,
    firedAt: null,
    autonomous: true,
    ...(input.impact.incidentKind === 'MINING' ? { zoneMinutes: COMMAND_FLOW.impacts.minefieldHours * 60 } : {}),
  };
}

/** Сработавшие автономные воздействия хранятся, пока нужны для перерывов между ними. */
export function pruneAutonomousIncidents(scripted: readonly ScriptedIncident[], now: string): readonly ScriptedIncident[] {
  const cutoff = Date.parse(now) - COMMAND_FLOW.impacts.retentionHours * 3_600_000;
  return scripted.filter(item => item.autonomous !== true || item.firedAt === null || Date.parse(item.at) >= cutoff);
}
