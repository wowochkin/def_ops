import type { ContactClass } from '../../agents/types';
import { OPERATION_COEFFICIENTS } from '../coefficients';
import { distanceKm, offsetKm } from '../geo';
import type { CommandUnit, Contact, OperationState, OperationSystem, StepContext } from '../types';

export function contactObservedClass(unit: CommandUnit, contact: Pick<Contact, 'source' | 'confidence'>): ContactClass {
  if (unit.service === 'LOGISTICS') return 'SUPPLY';
  if (unit.service === 'SIGNALS' || unit.echelon === 'ARMY' || unit.echelon === 'CORPS') return 'COMMAND_POST';
  if (contact.source === 'RECON' && contact.confidence < 0.5) return 'UNKNOWN';
  return 'COMBAT';
}

const coeffs = OPERATION_COEFFICIENTS.knowledge;
const combat = OPERATION_COEFFICIENTS.combat;

function stepHours(ctx: StepContext): number {
  return ctx.dtMinutes / 60;
}

function visibilityFactor(weather: OperationWeather | null): number {
  if (weather?.visibilityKm != null && weather.visibilityKm < coeffs.visibilityLowKm) {
    return coeffs.visibilityLowFactor;
  }
  return 1;
}

type OperationWeather = NonNullable<OperationState['weather']>;

function pickObserver(sideId: string, target: CommandUnit, units: Readonly<Record<string, CommandUnit>>): { unit: CommandUnit; d: number; radius: number } | null {
  let best: { unit: CommandUnit; d: number; radius: number } | null = null;
  let bestScore = Infinity;
  for (const unit of Object.values(units)) {
    if (unit.sideId !== sideId || unit.personnel.strength <= 0) continue;
    const radius = coeffs.detectRangeKm[unit.service];
    const d = distanceKm(unit.position, target.position);
    if (d > radius) continue;
    const score = d / radius;
    if (score < bestScore) {
      bestScore = score;
      best = { unit, d, radius };
    }
  }
  return best;
}

function mandatoryDetection(observer: CommandUnit, target: CommandUnit, d: number): boolean {
  const rObs = combat.engagementRangeKm[observer.service];
  const rTgt = combat.engagementRangeKm[target.service];
  return (rObs > 0 && d <= rObs) || (rTgt > 0 && d <= rTgt);
}

function makeContact(
  observerSideId: string,
  target: CommandUnit,
  observer: CommandUnit,
  d: number,
  radius: number,
  u: number,
  observedAt: string,
): Contact {
  const id = `${observerSideId}:${target.id}`;
  const confidence = coeffs.confidenceClose + (coeffs.confidenceEdge - coeffs.confidenceClose) * (d / radius);
  const pFalse = coeffs.falseReportProbability;

  if (u < pFalse) {
    const bearing = (2 * Math.PI * u) / pFalse;
    const partial: Contact = {
      id,
      observerSideId,
      unitId: target.id,
      position: offsetKm(target.position, bearing, coeffs.falseOffsetKm),
      observedAt,
      confidence,
      source: 'REPORT',
      isFalse: true,
    };
    return { ...partial, observedClass: contactObservedClass(target, partial) };
  }

  const bearing = (2 * Math.PI * (u - pFalse)) / (1 - pFalse);
  const err = coeffs.positionErrorCloseKm + (coeffs.positionErrorEdgeKm - coeffs.positionErrorCloseKm) * (d / radius);
  const source = observer.service === 'DRONES' ? 'DRONE' : 'RECON';
  const partial: Contact = {
    id,
    observerSideId,
    unitId: target.id,
    position: offsetKm(target.position, bearing, err),
    observedAt,
    confidence,
    source,
    isFalse: false,
  };
  return { ...partial, observedClass: contactObservedClass(target, partial) };
}

function ageContact(contact: Contact, hours: number): Contact | null {
  const confidence = contact.confidence * 0.5 ** (hours / coeffs.confidenceHalfLifeHours);
  if (confidence < coeffs.dropBelow) return null;
  return { ...contact, confidence };
}

export function upsertContact(state: OperationState, contact: Contact): OperationState {
  const list = [...(state.knowledge[contact.observerSideId] ?? [])];
  const index = list.findIndex(row => row.id === contact.id);
  if (index >= 0) list[index] = contact;
  else list.push(contact);
  return { ...state, knowledge: { ...state.knowledge, [contact.observerSideId]: list } };
}

export const knowledgeSystem: OperationSystem = {
  id: 'knowledge',
  step(state, ctx) {
    const hours = stepHours(ctx);
    const weather = ctx.weather ?? state.weather;
    const kVis = visibilityFactor(weather);
    const pDetect = Math.min(1, coeffs.detectRatePerHour * hours * kVis);
    const now = state.clock.now;
    const sideIds = state.scenario.sides.map(side => side.sideId);

    const updated = new Set<string>();
    const nextKnowledge: Record<string, Contact[]> = Object.fromEntries(
      sideIds.map(sideId => [sideId, [...(state.knowledge[sideId] ?? [])]]),
    );

    const targets = Object.values(state.units)
      .filter(unit => unit.personnel.strength > 0)
      .sort((a, b) => a.id.localeCompare(b.id));

    for (const sideId of sideIds) {
      for (const target of targets) {
        if (target.sideId === sideId) continue;
        const observerInfo = pickObserver(sideId, target, state.units);
        if (!observerInfo) continue;

        const { unit: observer, d, radius } = observerInfo;
        const contactId = `${sideId}:${target.id}`;
        let detected = mandatoryDetection(observer, target, d);
        if (!detected) {
          detected = ctx.rng.next(`detect:${sideId}:${target.id}`) < pDetect;
        }
        if (!detected) continue;

        const u = ctx.rng.next(`contact:${sideId}:${target.id}`);
        const contact = makeContact(sideId, target, observer, d, radius, u, now);
        const list = nextKnowledge[sideId]!;
        const index = list.findIndex(row => row.id === contactId);
        if (index >= 0) list[index] = contact;
        else list.push(contact);
        updated.add(contactId);
      }
    }

    for (const sideId of sideIds) {
      nextKnowledge[sideId] = nextKnowledge[sideId]!
        .map(contact => (updated.has(contact.id) ? contact : ageContact(contact, hours)))
        .filter((contact): contact is Contact => contact != null);
    }

    return { ...state, knowledge: nextKnowledge };
  },
};