import { centroid, geometryPoints } from '../decisions/geo';
import type { AssembledDecision } from '../decisions/types';
import { distanceKm } from '../operation/geo';
import type { LonLat, OperationState } from '../operation/types';

export type ModernActionKind =
  | 'MISSILE_STRIKE'
  | 'ARTILLERY_FIRE'
  | 'RECON_SORTIE'
  | 'STRIKE_DRONE_SORTIE'
  | 'LOITERING_STRIKE'
  | 'AIR_SORTIE'
  | 'EW_SUPPRESSION'
  | 'REMOTE_MINING'
  | 'DEMINING'
  | 'SABOTAGE_RAID'
  | 'RELOCATE_COMMAND_POST';

export const MODERN_ACTION_MAP: Readonly<Record<string, ModernActionKind>> = {
  'missile-strike-node': 'MISSILE_STRIKE',
  'artillery-fire-area': 'ARTILLERY_FIRE',
  'mlrs-salvo': 'ARTILLERY_FIRE',
  'drone-recon-sweep': 'RECON_SORTIE',
  'drone-strike': 'STRIKE_DRONE_SORTIE',
  'loitering-strike': 'LOITERING_STRIKE',
  'air-strike': 'AIR_SORTIE',
  'ew-suppress': 'EW_SUPPRESSION',
  'remote-mining': 'REMOTE_MINING',
  'demine-route': 'DEMINING',
  'special-raid': 'SABOTAGE_RAID',
  'command-post-relocate': 'RELOCATE_COMMAND_POST',
};

export type ModernOrder = Readonly<{
  decisionId: string;
  sideId: string;
  kind: ModernActionKind;
  unitIds: readonly string[];
  point: LonLat | null;
  amount: number;
  /** Огонь по району: наибольшее расстояние от центра до вершины района (у квадрата — половина диагонали). */
  areaRadiusKm?: number;
}>;

function orderFromDecision(decision: AssembledDecision, kind: ModernActionKind): ModernOrder {
  const points = geometryPoints(decision.geometry);
  const byCentre = (kind === 'ARTILLERY_FIRE' || kind === 'EW_SUPPRESSION') && decision.geometry?.kind === 'AREA';
  const point = (byCentre ? centroid(points) : points[0]) ?? null;
  const areaFire = kind === 'ARTILLERY_FIRE' && byCentre && point !== null;
  return {
    decisionId: decision.id,
    sideId: decision.sideId,
    kind,
    unitIds: decision.unitIds,
    point,
    amount: decision.resourceAmount ?? 1,
    ...(areaFire ? { areaRadiusKm: Math.max(0, ...points.map(vertex => distanceKm(point, vertex))) } : {}),
  };
}

export function pendingModernOrders(state: OperationState): readonly ModernOrder[] {
  const fired = new Set(state.modernWar?.firedDecisionIds ?? []);
  const orders: ModernOrder[] = [];
  for (const decision of Object.values(state.decisions)) {
    if (decision.status !== 'EXECUTING') continue;
    if (fired.has(decision.id)) continue;
    const kind = MODERN_ACTION_MAP[decision.actionTypeId];
    if (!kind) continue;
    orders.push(orderFromDecision(decision, kind));
  }
  return orders.sort((a, b) => a.decisionId.localeCompare(b.decisionId));
}

export function markOrderFired(state: OperationState, decisionId: string): OperationState {
  const fired = state.modernWar!.firedDecisionIds;
  if (fired.includes(decisionId)) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      firedDecisionIds: [...fired, decisionId],
    },
  };
}