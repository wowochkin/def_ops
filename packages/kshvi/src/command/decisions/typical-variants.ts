import type { StaffAreaId } from '../command-scenario';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { actionTypeById, AREA_SERVICES, AREA_TYPICAL_ACTION_IDS } from './action-types';
import { getAreaBounds, resourceAvailable } from './bounds';
import { evaluateDecision, evaluateDecisionWithoutForecast } from './evaluate';
import { isForecastRunning } from './forecast';
import { centroid } from './geo';
import { DECISION_RULES } from './rules';
import { TYPICAL_VARIANT_USER, type AssembledDecision, type DecisionGeometry, type DecisionSection } from './types';

export function typicalVariantId(sectionId: string, actionTypeId: string): string {
  return `var:${sectionId}:${actionTypeId}`;
}

function unitPool(state: OperationState, section: DecisionSection): readonly CommandUnit[] {
  const scopeIds = section.scope?.unitIds ?? [];
  if (section.kind === 'STANDING' && section.area !== 'DIRECTIONS' && scopeIds.length === 0) {
    const services = new Set(AREA_SERVICES[section.area as StaffAreaId]);
    return Object.values(state.units)
      .filter(unit => unit.sideId === section.sideId && services.has(unit.service))
      .sort((a, b) => a.id.localeCompare(b.id));
  }
  return scopeIds
    .map(unitId => state.units[unitId])
    .filter((unit): unit is CommandUnit => unit !== undefined)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function pickUnitIds(pool: readonly CommandUnit[], maxShare: number, needsUnits: boolean): readonly string[] {
  if (!needsUnits || pool.length === 0) return [];
  const picked: string[] = [];
  for (const unit of pool) {
    const next = [...picked, unit.id];
    if (next.length / pool.length > maxShare) break;
    picked.push(unit.id);
  }
  return picked;
}

function eventTarget(state: OperationState, section: DecisionSection): LonLat | null {
  const eventId = section.id.split(':').pop();
  const event = state.events.find(item => item.id === eventId);
  if (!event) return null;
  const custom = event.payload.section;
  if (custom && typeof custom === 'object' && 'target' in custom) {
    const target = (custom as { target?: LonLat | null }).target;
    return target ?? null;
  }
  return null;
}

function targetPoint(state: OperationState, section: DecisionSection, units: readonly CommandUnit[]): LonLat | null {
  if (section.kind === 'EVENT') {
    const fromEvent = eventTarget(state, section);
    if (fromEvent) return fromEvent;
  }
  if (units.length > 0) {
    return centroid(units.map(unit => unit.position)) ?? units[0]!.position;
  }
  const own = Object.values(state.units).filter(unit => unit.sideId === section.sideId);
  return centroid(own.map(unit => unit.position));
}

function variantGeometry(
  target: 'POINT' | 'AREA' | 'ROUTE' | 'LINE' | null,
  point: LonLat | null,
): DecisionGeometry | null {
  if (!target || !point) return null;
  if (target === 'POINT') {
    return { kind: 'POINT', coordinates: [point] };
  }
  if (target === 'AREA') {
    const [lon, lat] = point;
    const d = 0.05;
    return {
      kind: 'AREA',
      coordinates: [
        [lon - d, lat - d],
        [lon + d, lat - d],
        [lon + d, lat + d],
        [lon - d, lat + d],
      ],
    };
  }
  return null;
}

function buildTypicalVariant(
  state: OperationState,
  section: DecisionSection,
  actionTypeId: string,
): AssembledDecision {
  const action = actionTypeById(actionTypeId);
  const bounds = getAreaBounds(state, section.sideId, section.area);
  const pool = unitPool(state, section);
  const unitIds = pickUnitIds(pool, bounds.maxUnitShare, action?.needsUnits ?? false);
  const point = targetPoint(state, section, pool.filter(unit => unitIds.includes(unit.id)));
  const geometry = variantGeometry(action?.target ?? null, point);

  let resourceAmount: number | null = null;
  if (action?.resource) {
    const available = resourceAvailable(state, section.sideId, action.resource);
    resourceAmount = Math.floor(available * DECISION_RULES.variants.resourceShare);
  }

  const draft: AssembledDecision = {
    id: typicalVariantId(section.id, actionTypeId),
    sideId: section.sideId,
    sectionId: section.id,
    actionTypeId,
    unitIds,
    geometry,
    startAt: state.clock.now,
    resourceAmount,
    assembledBy: { userId: TYPICAL_VARIANT_USER, role: 'AGENT', area: section.area },
    status: 'DRAFT',
    forecast: null,
    feasibility: [],
    conflictsWith: [],
    escalationReasons: [],
    acceptedBy: null,
  };
  return evaluateDecisionWithoutForecast(state, draft);
}

export function ensureTypicalVariants(state: OperationState): OperationState {
  if (isForecastRunning()) {
    return state;
  }
  let decisions = { ...state.decisions };
  const perSection = DECISION_RULES.variants.perSection;

  for (const sections of Object.values(state.sections)) {
    for (const section of sections) {
      if (section.status !== 'OPEN') continue;
      // Стороне, которую ведут агенты, подсказки из типовых вариантов не нужны.
      if (state.sideControl?.[section.sideId] === 'AGENT') continue;
      const actionIds = AREA_TYPICAL_ACTION_IDS[section.area as StaffAreaId] ?? [];
      for (const actionTypeId of actionIds.slice(0, perSection)) {
        const id = typicalVariantId(section.id, actionTypeId);
        if (decisions[id]) continue;
        const evaluated = buildTypicalVariant({ ...state, decisions }, section, actionTypeId);
        decisions = { ...decisions, [id]: evaluated };
      }
    }
  }

  // Прогноз типовым вариантам дополняется понемногу, по порядку идентификаторов: просчёт вперёд дорог.
  const openSectionIds = new Set(
    Object.values(state.sections).flat().filter(section => section.status === 'OPEN').map(section => section.id),
  );
  // В расчёте планирования прогнозы не нужны (экрана решений нет): варианты остаются без прогноза.
  const waiting = state.planningRun ? [] : Object.values(decisions)
    .filter(item => item.assembledBy.userId === TYPICAL_VARIANT_USER
      && item.status === 'DRAFT' && item.forecast === null && openSectionIds.has(item.sectionId))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, DECISION_RULES.variants.forecastsPerStep);
  for (const item of waiting) {
    decisions = { ...decisions, [item.id]: evaluateDecision({ ...state, decisions }, item) };
  }

  const sectionsOut: Record<string, DecisionSection[]> = {};
  for (const [sideId, sections] of Object.entries(state.sections)) {
    sectionsOut[sideId] = sections.map(section => {
      const ids = Object.values(decisions)
        .filter(item => item.sectionId === section.id)
        .map(item => item.id)
        .sort((a, b) => a.localeCompare(b));
      return { ...section, decisionIds: ids };
    });
  }

  return { ...state, decisions, sections: sectionsOut as OperationState['sections'] };
}