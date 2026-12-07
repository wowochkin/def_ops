import { decisionMoraleEffect, truncateRoute } from '../morale/effects';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { PLANNING } from '../planning/coefficients';
import { actionTypeById } from './action-types';
import { deliveryDelayMinutes, executeNotBefore } from './delivery';
import { centroid, geometryPoints } from './geo';
import { DECISION_RULES } from './rules';
import type { AssembledDecision, DecisionDispatch, DecisionGeometry, DecisionSection } from './types';

const STRIKE_ACTION_IDS: ReadonlySet<string> = new Set([
  'artillery-fire-area', 'mlrs-salvo', 'air-strike', 'drone-strike', 'loitering-strike', 'missile-strike-node',
]);
const REPOSITION_ACTION_ID = 'artillery-reposition';

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

function minutesBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
}

function personnelLosses(units: Readonly<Record<string, CommandUnit>>, unitIds: readonly string[]): number {
  return unitIds.reduce((sum, id) => {
    const unit = units[id];
    if (!unit) return sum;
    return sum + unit.personnel.killed + unit.personnel.wounded;
  }, 0);
}

type DecisionActual = Readonly<{
  successful: boolean;
  lossesPersonnel: number;
  resourceSpent: number | null;
  durationMinutes: number;
}>;

function actualPayload(
  decision: AssembledDecision,
  state: OperationState,
  at: string,
  successful: boolean,
  resourceSpent: number | null,
  neverDelivered: boolean,
): DecisionActual {
  if (neverDelivered) {
    return { successful: false, lossesPersonnel: 0, resourceSpent: 0, durationMinutes: 0 };
  }
  const deliveredAt = decision.dispatch?.deliveredAt;
  const baseline = decision.dispatch?.baselineCasualties ?? 0;
  const lossesPersonnel = Math.max(0, personnelLosses(state.units, decision.unitIds) - baseline);
  const durationMinutes = deliveredAt ? minutesBetween(deliveredAt, at) : 0;
  return { successful, lossesPersonnel, resourceSpent, durationMinutes };
}

function findSection(state: OperationState, sectionId: string): DecisionSection | null {
  for (const rows of Object.values(state.sections)) {
    const match = rows.find(section => section.id === sectionId);
    if (match) return match;
  }
  return null;
}

function patchSection(
  state: OperationState,
  sectionId: string,
  patch: Partial<DecisionSection>,
): OperationState {
  const sections = { ...state.sections } as Record<string, DecisionSection[]>;
  for (const sideId of Object.keys(sections)) {
    const list = sections[sideId];
    if (!list) continue;
    const index = list.findIndex(item => item.id === sectionId);
    if (index < 0) continue;
    const next = [...list];
    next[index] = { ...next[index]!, ...patch };
    sections[sideId] = next;
    return { ...state, sections };
  }
  return state;
}

function lerpLonLat(a: LonLat, b: LonLat, t: number): LonLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function nearestGeometryPoint(position: LonLat, geometry: DecisionGeometry): LonLat {
  const points = geometryPoints(geometry);
  if (points.length === 0) return position;
  if (geometry.kind === 'POINT') return points[0]!;

  let best = points[0]!;
  let bestDist = distanceKm(position, best);
  for (const point of points) {
    const dist = distanceKm(position, point);
    if (dist < bestDist) {
      bestDist = dist;
      best = point;
    }
  }
  const center = centroid(points);
  if (center) {
    const dist = distanceKm(position, center);
    if (dist < bestDist) {
      best = center;
    }
  }
  if (geometry.kind === 'ROUTE' || geometry.kind === 'LINE') {
    const alongSteps = 32;
    for (let i = 0; i < points.length - 1; i++) {
      for (let j = 0; j <= alongSteps; j += 1) {
        const point = lerpLonLat(points[i]!, points[i + 1]!, j / alongSteps);
        const dist = distanceKm(position, point);
        if (dist < bestDist) {
          bestDist = dist;
          best = point;
        }
      }
    }
  }
  return best;
}

function unitRoute(
  unit: CommandUnit,
  geometry: DecisionGeometry | null,
  distorted: boolean,
  ctx: StepContext,
  decisionId: string,
  unitId: string,
  executionShare: number,
  slot: LonLat | null = null,
): readonly LonLat[] | null {
  if (!geometry) return null;
  if (geometry.kind === 'AREA' && slot) {
    return [unit.position, distorted ? offsetPoint(slot, ctx, decisionId, unitId) : slot];
  }
  if (geometry.kind === 'ROUTE') {
    // Каждая часть идёт параллельно стрелке от своего места: строй сохраняется, части не сходятся в одну точку.
    const start = geometry.coordinates[0];
    const dx = start ? unit.position[0] - start[0] : 0;
    const dy = start ? unit.position[1] - start[1] : 0;
    let route: readonly LonLat[] = truncateRoute(geometry.coordinates, executionShare).map(([lon, lat]) => [lon + dx, lat + dy] as LonLat);
    if (!distorted || route.length === 0) return route;
    const last = route[route.length - 1]!;
    return [...route.slice(0, -1), offsetPoint(last, ctx, decisionId, unitId)];
  }
  const target = nearestGeometryPoint(unit.position, geometry);
  const end = distorted ? offsetPoint(target, ctx, decisionId, unitId) : target;
  return [unit.position, end];
}

const KM_PER_DEG = 111.195;

/**
 * Места группы в районе: строй группы, ужатый до размеров района. Если при этом части сходятся ближе половины
 * интервала, они встают фронтом поперёк направления движения через deployment.minSpacingKm в порядке своего
 * положения слева направо, по unitsPerRow в линии, следующие линии — позади. Иначе дивизии сходились в одну точку.
 */
function areaSlots(units: readonly CommandUnit[], ring: readonly LonLat[]): Map<string, LonLat> {
  const slots = new Map<string, LonLat>();
  const center = centroid(ring);
  const group = centroid(units.map(unit => unit.position));
  if (!center || !group) return slots;
  const kept = units.map(unit => [unit.id, formationPoint(unit.position, group, ring) ?? center] as const);
  const { minSpacingKm, unitsPerRow } = DECISION_RULES.deployment;
  const crowded = kept.some(([, a], i) => kept.some(([, b], j) => j > i && distanceKm(a, b) < minSpacingKm / 2));
  if (!crowded) {
    for (const [id, point] of kept) slots.set(id, point);
    return slots;
  }
  const kx = KM_PER_DEG * Math.cos((center[1] * Math.PI) / 180);
  let ax = (center[0] - group[0]) * kx;
  let ay = (center[1] - group[1]) * KM_PER_DEG;
  const len = Math.hypot(ax, ay);
  if (len < 1e-6) { ax = 0; ay = 1; } else { ax /= len; ay /= len; }
  const lx = ay;
  const ly = -ax;
  const lateral = (point: LonLat): number => (point[0] - group[0]) * kx * lx + (point[1] - group[1]) * KM_PER_DEG * ly;
  const order = [...units].sort((a, b) => lateral(a.position) - lateral(b.position) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const perRow = Math.max(1, Math.min(unitsPerRow, order.length));
  order.forEach((unit, i) => {
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, order.length - row * perRow);
    const side = (i - row * perRow - (inRow - 1) / 2) * minSpacingKm;
    const back = row * minSpacingKm;
    const x = lx * side - ax * back;
    const y = ly * side - ay * back;
    slots.set(unit.id, [center[0] + x / kx, center[1] + y / KM_PER_DEG]);
  });
  return slots;
}

/** Место части в районе: её смещение от центра группы, ужатое до размеров района. */
function formationPoint(position: LonLat, groupCenter: LonLat, ring: readonly LonLat[]): LonLat | null {
  const center = centroid(ring);
  if (!center) return null;
  const radius = Math.max(...ring.map(point => Math.hypot(point[0] - center[0], point[1] - center[1])));
  const dx = position[0] - groupCenter[0];
  const dy = position[1] - groupCenter[1];
  const spread = Math.hypot(dx, dy);
  const k = spread > radius * 0.8 && spread > 0 ? (radius * 0.8) / spread : 1;
  return [center[0] + dx * k, center[1] + dy * k];
}

function offsetPoint(point: LonLat, ctx: StepContext, decisionId: string, unitId: string): LonLat {
  const sign = ctx.rng.next(`decision.distortion.dir:${decisionId}:${unitId}`) < 0.5 ? -1 : 1;
  const offset = DECISION_RULES.delivery.distortionOffsetDeg * sign;
  return [point[0] + offset, point[1] + offset];
}

const PLAN_TIMER_ACTIONS = new Set(['attack', 'commit-second-echelon']);

function executionTimerMinutes(state: OperationState, decision: AssembledDecision): number {
  // Атака и ввод второго эшелона плана удара завершаются по прибытию частей; таймер прогноза их не обрывает —
  // он идёт до конца суток плана.
  const plan = state.strikePlan;
  if (plan && PLAN_TIMER_ACTIONS.has(decision.actionTypeId) && decision.dispatch?.executingSince
    && plan.issuedDecisionIds.includes(decision.id)) {
    const endMs = Date.parse(plan.acceptedAt) + PLANNING.formation.dayTaskHours * 3_600_000;
    return Math.max(0, Math.ceil((endMs - Date.parse(decision.dispatch.executingSince)) / 60_000));
  }
  const forecast = decision.forecast;
  const fallback = DECISION_RULES.delivery.connectedMinutes;
  if (!forecast) return fallback;
  const tempo = decision.moraleApplied?.tempoFactor;
  if (forecast.baseDurationMinutes != null && tempo != null && tempo > 0) {
    return Math.round(forecast.baseDurationMinutes / tempo);
  }
  if (forecast.marchMinutes != null) return forecast.marchMinutes;
  return forecast.durationMinutes;
}

function spendResource(
  state: OperationState,
  decision: AssembledDecision,
  deliveredUnitIds: readonly string[],
): { state: OperationState; spent: number | null } {
  const action = actionTypeById(decision.actionTypeId);
  const amount = decision.resourceAmount;
  if (!action?.resource || amount === null || amount <= 0) {
    return { state, spent: null };
  }
  if (action.resource !== 'MISSILES' && action.resource !== 'AMMO_SALVOS') {
    return { state, spent: null };
  }
  const service = action.resource === 'MISSILES' ? 'MISSILE' : 'ARTILLERY';
  const spenders = deliveredUnitIds.filter(unitId => {
    const unit = state.units[unitId];
    return unit && unit.service === service;
  });
  if (spenders.length === 0) return { state, spent: null };

  let units = { ...state.units } as Record<string, CommandUnit>;
  let left = Math.floor(amount);
  const shareBase = Math.floor(amount / spenders.length);
  for (let i = 0; i < spenders.length; i += 1) {
    const unitId = spenders[i]!;
    const unit = units[unitId];
    if (!unit) continue;
    const stock = unit.stocks.ammoSalvos;
    if (stock === null) continue;
    const share = i === spenders.length - 1 ? left : shareBase;
    const spend = Math.max(0, Math.min(share, stock));
    left -= spend;
    units[unitId] = {
      ...unit,
      stocks: { ...unit.stocks, ammoSalvos: stock - spend },
    };
  }
  return { state: { ...state, units }, spent: amount - left };
}

function previousStandingDecision(state: OperationState, section: DecisionSection): string | null {
  let bestId: string | null = null;
  let bestAt = -Infinity;
  for (const decision of Object.values(state.decisions)) {
    if (decision.sectionId !== section.id) continue;
    if (decision.status === 'REJECTED') continue;
    const since = decision.dispatch?.executingSince;
    if (since === null || since === undefined) continue;
    const at = Date.parse(since);
    if (at >= bestAt) {
      bestAt = at;
      bestId = decision.id;
    }
  }
  return bestId;
}

function finishPreviousActive(
  state: OperationState,
  section: DecisionSection,
  nextActiveId: string,
  decisions: Record<string, AssembledDecision>,
  newUnitIds: readonly string[],
): { state: OperationState; decisions: Record<string, AssembledDecision> } {
  const prevId = section.activeDecisionId;
  if (!prevId || prevId === nextActiveId) return { state, decisions };
  const prev = decisions[prevId];
  if (!prev || prev.status === 'DONE' || prev.status === 'FAILED' || prev.status === 'REJECTED') {
    return { state, decisions };
  }
  // Удар, начатый в этом же шаге, наносится следующим шагом (современная война идёт раньше исполнения):
  // новое решение секции его не снимает. Не открывший огня удар позже снимается, как любое решение.
  if (STRIKE_ACTION_IDS.has(prev.actionTypeId) && prev.dispatch?.executingSince === state.clock.now) {
    return { state, decisions };
  }
  // Смена огневых позиций и огонь других орудий секции идут одновременно: орудия доходят и стреляют.
  const next = decisions[nextActiveId];
  const disjoint = !prev.unitIds.some(unitId => newUnitIds.includes(unitId));
  if (disjoint && (prev.actionTypeId === REPOSITION_ACTION_ID
    || (next?.actionTypeId === REPOSITION_ACTION_ID && STRIKE_ACTION_IDS.has(prev.actionTypeId)))) {
    return { state, decisions };
  }

  let units = { ...state.units } as Record<string, CommandUnit>;
  for (const unitId of prev.unitIds) {
    if (newUnitIds.includes(unitId)) continue;
    const unit = units[unitId];
    if (unit?.activeDecisionId === prevId) {
      units[unitId] = { ...unit, activeDecisionId: null, route: null };
    }
  }

  const baseDispatch: DecisionDispatch = prev.dispatch ?? {
    sentAt: state.clock.startAt,
    deliverAt: state.clock.startAt,
    deliveredAt: state.clock.startAt,
    deliveredUnitIds: [...prev.unitIds],
    distortedUnitIds: [],
    executingSince: null,
    resourceSpent: null,
    baselineCasualties: null,
  };
  const updated = {
    ...prev,
    status: 'DONE' as const,
    dispatch: { ...baseDispatch, executingSince: baseDispatch.executingSince ?? state.clock.startAt },
  };
  return {
    state: { ...state, units },
    decisions: { ...decisions, [prevId]: updated },
  };
}

export function isIrreversible(state: OperationState, decision: AssembledDecision): boolean {
  const action = actionTypeById(decision.actionTypeId);
  if (action?.irreversible && (decision.status === 'EXECUTING' || decision.status === 'DONE')) {
    return true;
  }
  const section = findSection(state, decision.sectionId);
  if (!section) return false;
  if (section.activeDecisionId === decision.id && section.irreversibleAt
    && Date.parse(state.clock.now) >= Date.parse(section.irreversibleAt)) {
    return true;
  }
  return false;
}

function shouldStepDecision(decision: AssembledDecision): boolean {
  switch (decision.status) {
    case 'ACCEPTED':
    case 'SENT':
    case 'DELIVERED':
      return true;
    case 'EXECUTING':
      return decision.dispatch != null;
    case 'REJECTED':
      return decision.dispatch?.executingSince != null;
    default:
      return false;
  }
}

function stepDecision(
  state: OperationState,
  ctx: StepContext,
  decision: AssembledDecision,
  decisions: Record<string, AssembledDecision>,
): { state: OperationState; decisions: Record<string, AssembledDecision> } {
  const now = state.clock.now;
  const nowMs = Date.parse(now);

  if (decision.status === 'ACCEPTED') {
    const sentAt = addMinutes(now, -ctx.dtMinutes);
    const delay = deliveryDelayMinutes(state, decision);
    const dispatch: DecisionDispatch = {
      sentAt,
      deliverAt: addMinutes(sentAt, delay),
      deliveredAt: null,
      deliveredUnitIds: [],
      distortedUnitIds: [],
      executingSince: null,
      resourceSpent: null,
      baselineCasualties: null,
    };
    decisions = { ...decisions, [decision.id]: { ...decision, status: 'SENT', dispatch } };
    return { state, decisions };
  }

  if (decision.status === 'REJECTED' && decision.dispatch && decision.dispatch.executingSince !== null) {
    let units = { ...state.units } as Record<string, CommandUnit>;
    for (const unitId of decision.unitIds) {
      const unit = units[unitId];
      if (unit?.activeDecisionId === decision.id) {
        units[unitId] = { ...unit, activeDecisionId: null, route: null };
      }
    }
    state = { ...state, units };
    const section = findSection(state, decision.sectionId);
    if (section) {
      const restoreId = previousStandingDecision(state, section);
      state = patchSection(state, section.id, { activeDecisionId: restoreId });
    }
    return { state, decisions };
  }

  const dispatch = decision.dispatch;
  if (!dispatch) return { state, decisions };

  if (decision.status === 'SENT' && nowMs > Date.parse(dispatch.deliverAt)) {
    const deliveredUnitIds: string[] = [];
    const missedUnitIds: string[] = [];
    for (const unitId of decision.unitIds) {
      const unit = state.units[unitId];
      if (unit && unit.comms !== 'LOST' && unit.personnel.strength > 0) {
        deliveredUnitIds.push(unitId);
      } else {
        missedUnitIds.push(unitId);
      }
    }
    const action = actionTypeById(decision.actionTypeId);
    const requiresDeliveredUnits = (action?.needsUnits ?? true) && decision.unitIds.length > 0;
    if (deliveredUnitIds.length === 0 && requiresDeliveredUnits) {
      const updated = { ...decision, status: 'NOT_DELIVERED' as const, dispatch: { ...dispatch, deliveredAt: now, deliveredUnitIds, distortedUnitIds: [], baselineCasualties: null } };
      decisions = { ...decisions, [decision.id]: updated };
      ctx.emit({
        at: now,
        type: 'decision.failed',
        sideId: decision.sideId,
        payload: {
          decisionId: decision.id,
          cause: 'NOT_DELIVERED',
          unitIds: [...decision.unitIds],
          actual: actualPayload(decision, state, now, false, 0, true),
        },
      });
      return { state, decisions };
    }
    const distortedUnitIds: string[] = [];
    const { distortionProbability } = DECISION_RULES.delivery;
    for (const unitId of deliveredUnitIds) {
      const unit = state.units[unitId];
      if (unit?.comms !== 'DEGRADED') continue;
      if (ctx.rng.next(`decision.distortion:${decision.id}:${unitId}`) < distortionProbability) {
        distortedUnitIds.push(unitId);
      }
    }
    const baselineCasualties = personnelLosses(state.units, decision.unitIds);
    const updated = {
      ...decision,
      status: 'DELIVERED' as const,
      dispatch: { ...dispatch, deliveredAt: now, deliveredUnitIds, distortedUnitIds, baselineCasualties },
    };
    decisions = { ...decisions, [decision.id]: updated };
    ctx.emit({
      at: now,
      type: 'decision.delivered',
      sideId: decision.sideId,
      payload: { decisionId: decision.id, unitIds: deliveredUnitIds, missedUnitIds, distortedUnitIds, baselineCasualties },
    });
    return { state, decisions };
  }

  if (decision.status === 'DELIVERED' && nowMs >= Date.parse(executeNotBefore(state, decision))) {
    const moraleApplied = decisionMoraleEffect(state, decision);
    const deliveredIds = [...dispatch.deliveredUnitIds];
    const distorted = new Set(dispatch.distortedUnitIds);
    let units = { ...state.units } as Record<string, CommandUnit>;
    const slots = decision.geometry?.kind === 'AREA' && deliveredIds.length > 1
      ? areaSlots(deliveredIds.flatMap(unitId => (units[unitId] ? [units[unitId]!] : [])), geometryPoints(decision.geometry))
      : new Map<string, LonLat>();
    for (const unitId of deliveredIds) {
      const unit = units[unitId];
      if (!unit) continue;
      const route = unitRoute(
        unit,
        decision.geometry,
        distorted.has(unitId),
        ctx,
        decision.id,
        unitId,
        moraleApplied.executionShare,
        slots.get(unitId) ?? null,
      );
      units[unitId] = { ...unit, activeDecisionId: decision.id, route };
    }
    state = { ...state, units };
    const spent = spendResource(state, decision, deliveredIds);
    state = spent.state;
    const executingSince = now;
    let section = findSection(state, decision.sectionId);
    if (section) {
      const prev = finishPreviousActive(state, section, decision.id, decisions, deliveredIds);
      state = prev.state;
      decisions = prev.decisions;
      state = patchSection(state, section.id, { activeDecisionId: decision.id });
    }
    const updated = {
      ...decision,
      status: 'EXECUTING' as const,
      moraleApplied,
      dispatch: { ...dispatch, executingSince, resourceSpent: spent.spent },
    };
    decisions = { ...decisions, [decision.id]: updated };
    ctx.emit({
      at: now,
      type: 'decision.executed',
      sideId: decision.sideId,
      payload: {
        decisionId: decision.id,
        phase: 'STARTED',
        unitIds: deliveredIds,
        resourceSpent: spent.spent,
        morale: moraleApplied,
        actual: actualPayload(updated, state, now, false, spent.spent, false),
      },
    });
    return { state, decisions };
  }

  if (decision.status === 'EXECUTING' && dispatch.executingSince !== null) {
    const endMs = Date.parse(dispatch.executingSince) + executionTimerMinutes(state, decision) * 60_000;
    const deliveredIds = [...dispatch.deliveredUnitIds];
    const allLost = deliveredIds.length > 0
      && deliveredIds.every(unitId => (state.units[unitId]?.personnel.strength ?? 0) <= 0);
    if (allLost) {
      let units = { ...state.units } as Record<string, CommandUnit>;
      for (const unitId of deliveredIds) {
        const unit = units[unitId];
        if (unit?.activeDecisionId === decision.id) {
          units[unitId] = { ...unit, activeDecisionId: null, route: null };
        }
      }
      state = { ...state, units };
      const updated = { ...decision, status: 'FAILED' as const };
      decisions = { ...decisions, [decision.id]: updated };
      ctx.emit({
        at: now,
        type: 'decision.failed',
        sideId: decision.sideId,
        payload: {
          decisionId: decision.id,
          cause: 'UNITS_LOST',
          unitIds: deliveredIds,
          actual: actualPayload(decision, state, now, false, dispatch.resourceSpent ?? 0, false),
        },
      });
      return { state, decisions };
    }
    // Манёвр по направлению и смена огневых позиций выполнены, когда все уцелевшие части дошли: таймер прогноза
    // у большого наступления может растянуться на дни, а части уже стоят на рубеже.
    const arrived = decision.geometry !== null
      && (actionTypeById(decision.actionTypeId)?.area === 'DIRECTIONS' || decision.actionTypeId === REPOSITION_ACTION_ID)
      && nowMs > Date.parse(dispatch.executingSince)
      && deliveredIds.length > 0
      && deliveredIds.every(unitId => {
        const unit = state.units[unitId];
        return !unit || unit.personnel.strength <= 0 || unit.activeDecisionId !== decision.id || unit.route === null;
      });
    if (nowMs >= endMs || arrived) {
      let units = { ...state.units } as Record<string, CommandUnit>;
      for (const unitId of deliveredIds) {
        const unit = units[unitId];
        if (unit?.activeDecisionId === decision.id) {
          units[unitId] = { ...unit, activeDecisionId: null, route: null };
        }
      }
      state = { ...state, units };
      const updated = { ...decision, status: 'DONE' as const };
      decisions = { ...decisions, [decision.id]: updated };
      ctx.emit({
        at: now,
        type: 'decision.executed',
        sideId: decision.sideId,
        payload: {
          decisionId: decision.id,
          phase: 'DONE',
          unitIds: deliveredIds,
          resourceSpent: dispatch.resourceSpent,
          actual: actualPayload(decision, state, now, true, dispatch.resourceSpent ?? 0, false),
        },
      });
      return { state, decisions };
    }
  }

  return { state, decisions };
}

export const DECISION_EXECUTION_SYSTEM: OperationSystem = {
  id: 'decision-execution',
  step(state, ctx) {
    const ids = Object.keys(state.decisions).sort((a, b) => a.localeCompare(b));
    let next = state;
    let decisions = { ...state.decisions } as Record<string, AssembledDecision>;
    const activeIds = ids.filter(id => shouldStepDecision(decisions[id]!));
    for (let pass = 0; pass < 4; pass += 1) {
      let changed = false;
      for (const id of activeIds) {
        const decision = decisions[id];
        if (!decision || !shouldStepDecision(decision)) continue;
        const before = decision.status;
        const stepped = stepDecision(next, ctx, decision, decisions);
        next = stepped.state;
        decisions = stepped.decisions;
        if (decisions[id]!.status !== before) changed = true;
      }
      if (!changed) break;
    }
    return { ...next, decisions };
  },
};