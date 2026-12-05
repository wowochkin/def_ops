import type { AssembledDecision, DecisionGeometry } from '../decisions/types';
import { actionTypeById } from '../decisions/action-types';
import { centroid, geometryPoints } from '../decisions/geo';
import { MODERN_ACTION_MAP } from '../modern-war/orders';
import { skyDensityAt } from '../modern-war/sky';
import type { SkyDensity } from '../command-scenario';
import { offsetKm, pointInPolygon } from '../operation/geo';
import type { LonLat, OperationState, OperationSystem, Report, TerrainZone } from '../operation/types';
import { COMMAND_AGENTS, unitHash } from './coefficients';

const ACTIVE_STATUSES = new Set(['DELIVERED', 'EXECUTING', 'DONE']);
const EW_KINDS = new Set<TerrainZone['kind']>(['EW_COMMS', 'EW_GNSS']);

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

function decisionCenter(geometry: DecisionGeometry | null | undefined): LonLat | null {
  if (!geometry) return null;
  const points = geometryPoints(geometry);
  if (points.length === 0) return null;
  return centroid(points);
}

function lagReportId(decisionId: string, observerSideId: string): string {
  return `lag-${decisionId}-${observerSideId}`;
}

function isJammedAt(state: OperationState, position: LonLat, observerSideId: string): boolean {
  for (const zone of state.terrain.zones ?? []) {
    if (!EW_KINDS.has(zone.kind)) continue;
    if (zone.sideId === null || zone.sideId === observerSideId) continue;
    if (pointInPolygon(position, zone.polygon)) return true;
  }
  return false;
}

function coeff(density: SkyDensity) {
  const { lagMinutes, errorKm, confidence } = COMMAND_AGENTS.observationLag;
  return {
    lagMinutes: lagMinutes[density],
    errorKm: errorKm[density],
    confidence: confidence[density],
  };
}

function formatPosition(position: LonLat): string {
  return `ш. ${position[1].toFixed(2)}, д. ${position[0].toFixed(2)}`;
}

function actionCharacter(actionTypeId: string): 'Выдвижение' | 'Огневое воздействие' {
  // Смена огневых позиций лежит в области «Огонь», но для противника это движение орудий, а не огонь.
  if (actionTypeId === 'artillery-reposition') return 'Выдвижение';
  const action = actionTypeById(actionTypeId);
  if (action?.area === 'FIRES') return 'Огневое воздействие';
  const modernKind = MODERN_ACTION_MAP[actionTypeId];
  if (modernKind) {
    if (modernKind === 'RECON_SORTIE' || modernKind === 'DEMINING' || modernKind === 'RELOCATE_COMMAND_POST') {
      return 'Выдвижение';
    }
    return 'Огневое воздействие';
  }
  return 'Выдвижение';
}

function displacedCenter(
  seed: string,
  decisionId: string,
  observerSideId: string,
  center: LonLat,
  errorKm: number,
): LonLat {
  const bearing = unitHash(seed, decisionId, observerSideId, 'dx') * 2 * Math.PI;
  const rangeKm = unitHash(seed, decisionId, observerSideId, 'dy') * errorKm;
  return offsetKm(center, bearing, rangeKm);
}

function buildLagReport(
  state: OperationState,
  seed: string,
  decision: AssembledDecision,
  observerSideId: string,
): Report | null {
  const center = decisionCenter(decision.geometry);
  if (!center) return null;

  const density = skyDensityAt(state.sky, center) ?? 'LOW';
  const { lagMinutes, errorKm, confidence } = coeff(density);
  let lag = lagMinutes;
  if (isJammedAt(state, center, observerSideId)) {
    lag *= COMMAND_AGENTS.observationLag.ewMultiplier;
  }

  const at = decision.startAt;
  const receivedAt = addMinutes(at, lag);
  const reported = displacedCenter(seed, decision.id, observerSideId, center, errorKm);

  let character: 'Выдвижение' | 'Огневое воздействие' | 'Неопределённо' = actionCharacter(decision.actionTypeId);
  if (unitHash(seed, decision.id, observerSideId, 'cls') >= confidence) {
    character = 'Неопределённо';
  }

  const action = actionTypeById(decision.actionTypeId);
  const severity = action?.irreversible ? 'IMPORTANT' : 'ROUTINE';

  return {
    id: lagReportId(decision.id, observerSideId),
    sideId: observerSideId,
    area: 'INTELLIGENCE',
    at,
    receivedAt,
    severity,
    kind: 'enemy.activity',
    facts: [
      { label: 'Район действий', value: formatPosition(reported), unit: null },
      { label: 'Погрешность района', value: errorKm, unit: 'км' },
      { label: 'Характер действий', value: character, unit: null },
    ],
    unitIds: [],
    contradictsReportId: null,
    isFalse: false,
  };
}

export const OBSERVATION_LAG_SYSTEM: OperationSystem = {
  id: 'observation-lag',
  step(state) {
    const seed = state.rng.seed;
    const sideIds = state.scenario.sides.map(side => side.sideId);
    let reports = { ...state.reports };

    for (const decision of Object.values(state.decisions)) {
      if (!ACTIVE_STATUSES.has(decision.status)) continue;
      if (!decision.geometry) continue;

      for (const observerSideId of sideIds) {
        if (observerSideId === decision.sideId) continue;

        const id = lagReportId(decision.id, observerSideId);
        const existing = (reports[observerSideId] ?? []).some(report => report.id === id);
        if (existing) continue;

        const report = buildLagReport(state, seed, decision, observerSideId);
        if (!report) continue;

        reports = {
          ...reports,
          [observerSideId]: [...(reports[observerSideId] ?? []), report],
        };
      }
    }

    return { ...state, reports };
  },
};