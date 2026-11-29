import { distanceKm } from '../operation/geo';
import type { LonLat } from '../operation/types';
import type { SideProjection } from '../operation/projection';
import { COMMAND_AGENTS, unitHash } from './coefficients';
import { clusterContacts } from './clusters';
import type { AgentTarget, AgentTargetKind } from './types';

type SideContact = SideProjection['contacts'][number];

function centroid(points: readonly LonLat[]): LonLat {
  const lon = points.reduce((sum, point) => sum + point[0], 0) / points.length;
  const lat = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  return [lon, lat];
}

function nearestOwnKm(view: SideProjection, position: LonLat): number {
  const own = view.ownUnits;
  if (own.length === 0) return 0;
  return Math.min(...own.map(unit => distanceKm(unit.position, position)));
}

function ageMinutes(view: SideProjection, contacts: readonly SideContact[]): number {
  const now = Date.parse(view.clock.now);
  const freshest = Math.max(...contacts.map(contact => Date.parse(contact.observedAt)));
  return Math.max(0, (now - freshest) / 60_000);
}

function targetConfidence(contacts: readonly SideContact[]): number {
  if (contacts.length === 0) return 0;
  return contacts.reduce((sum, contact) => sum + contact.confidence, 0) / contacts.length;
}

function makeTarget(
  view: SideProjection,
  kind: AgentTargetKind,
  position: LonLat,
  contacts: readonly SideContact[],
  viaSky: boolean,
): AgentTarget {
  return {
    id: `${kind}:${unitHash(position[0], position[1]).toString(36)}`,
    kind,
    position,
    contactIds: contacts.map(contact => contact.id).sort((a, b) => a.localeCompare(b)),
    confidence: targetConfidence(contacts),
    ageMinutes: ageMinutes(view, contacts),
    viaSky,
    nearestOwnKm: nearestOwnKm(view, position),
  };
}

function isCombat(contact: SideContact): boolean {
  return contact.observedClass !== 'COMMAND_POST' && contact.observedClass !== 'SUPPLY';
}

export function classifyTargets(view: SideProjection): readonly AgentTarget[] {
  const { clusterRadiusKm, minClusterSize, junctionGapKm, junctionClearKm, rearFactor } = COMMAND_AGENTS.targets;
  const contacts = [...view.contacts];
  const used = new Set<string>();
  const targets: AgentTarget[] = [];

  for (const contact of contacts) {
    if (contact.observedClass !== 'COMMAND_POST') continue;
    used.add(contact.id);
    targets.push(makeTarget(view, 'COMMAND_POST', contact.position, [contact], false));
  }
  for (const contact of contacts) {
    if (contact.observedClass !== 'SUPPLY') continue;
    used.add(contact.id);
    targets.push(makeTarget(view, 'SUPPLY', contact.position, [contact], false));
  }

  const clusters = clusterContacts(
    contacts.filter(contact => !used.has(contact.id)),
    clusterRadiusKm,
  );
  for (const cluster of clusters) {
    if (cluster.length < minClusterSize) continue;
    if (!cluster.some(contact => contact.source === 'SATELLITE' || contact.source === 'DRONE')) continue;
    for (const contact of cluster) used.add(contact.id);
    targets.push(makeTarget(view, 'CONCENTRATION', centroid(cluster.map(item => item.position)), cluster, true));
  }

  const combatContacts = contacts.filter(contact => isCombat(contact) && !used.has(contact.id));
  const combatClusters = clusterContacts(combatContacts, clusterRadiusKm).filter(cluster => cluster.length > 0);
  for (let i = 0; i < combatClusters.length; i += 1) {
    for (let j = i + 1; j < combatClusters.length; j += 1) {
      const left = combatClusters[i]!;
      const right = combatClusters[j]!;
      const leftCenter = centroid(left.map(item => item.position));
      const rightCenter = centroid(right.map(item => item.position));
      const gap = distanceKm(leftCenter, rightCenter);
      if (gap < junctionGapKm.min || gap > junctionGapKm.max) continue;
      const middle = centroid([leftCenter, rightCenter]);
      const junctionIds = new Set([...left, ...right].map(contact => contact.id));
      const obstructed = contacts.some(
        contact => !junctionIds.has(contact.id) && distanceKm(contact.position, middle) <= junctionClearKm,
      );
      if (obstructed) continue;
      const junctionContacts = [...left, ...right];
      if (junctionContacts.some(contact => used.has(contact.id))) continue;
      for (const contact of junctionContacts) used.add(contact.id);
      targets.push(makeTarget(view, 'JUNCTION', middle, junctionContacts, false));
    }
  }

  const nearestDistances = contacts.map(contact => nearestOwnKm(view, contact.position)).sort((a, b) => a - b);
  const median = nearestDistances.length === 0
    ? 0
    : nearestDistances.length % 2 === 1
      ? nearestDistances[(nearestDistances.length - 1) / 2]!
      : (nearestDistances[nearestDistances.length / 2 - 1]! + nearestDistances[nearestDistances.length / 2]!) / 2;
  const rearThreshold = rearFactor * median;

  const remaining = contacts.filter(contact => !used.has(contact.id));
  const frontBuckets = new Map<string, SideContact[]>();

  for (const contact of remaining) {
    const ownKm = nearestOwnKm(view, contact.position);
    if (ownKm >= rearThreshold) {
      used.add(contact.id);
      targets.push(makeTarget(view, 'REAR', contact.position, [contact], false));
      continue;
    }
    const key = `${contact.position[0]}\u0001${contact.position[1]}`;
    const bucket = frontBuckets.get(key) ?? [];
    bucket.push(contact);
    frontBuckets.set(key, bucket);
  }

  for (const bucket of frontBuckets.values()) {
    targets.push(makeTarget(view, 'FRONT', bucket[0]!.position, bucket, false));
  }

  return targets.sort((a, b) => a.id.localeCompare(b.id));
}