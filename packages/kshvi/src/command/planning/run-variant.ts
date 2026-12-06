import { agentCycleDue, agentSides } from '../agents/control';
import { applyAgentPlan, planAgentCycle } from '../agents/agent-cycle';
import type { AgentPosture } from '../agents/types';
import { advanceOperation } from '../operation/advance';
import type { OperationFact, OperationState } from '../operation/types';
import { PLANNING } from './coefficients';
import { applyStrikePlan } from './apply';
import { createPlanningFork } from './fork';
import { frontKmOf } from '../agents/strike-plan';
import { arrowLengthKm, firstCrossKm, pointInStrip } from './geometry';
import type { Formation, StrikeArrow, StrikePlan } from './types';

export type PostureSource = (state: OperationState, sideId: string) => Promise<AgentPosture>;

export type VariantProgress = Readonly<{
  arrowId: string;
  modelAt: string;
  fraction: number;
  phase: StrikePlan['phase'] | null;
  note: string | null;
  /** Где свои живые части сейчас, unitId → [долгота, широта]. */
  positions?: Readonly<Record<string, readonly [number, number]>>;
  /** Где противник по последним сведениям своей стороны. */
  seen?: Readonly<Record<string, readonly [number, number]>>;
}>;

export type TimelineRow = Readonly<{ at: string; text: string }>;

export type VariantRun = Readonly<{
  start: OperationState;
  end: OperationState;
  formation: Formation;
  issues: readonly string[];
  timeline: readonly TimelineRow[];
  /** Подавление частей противника в момент, когда план перешёл к атаке; нет — атака не началась. */
  assaultSnapshot?: Readonly<{ at: string; suppression: Readonly<Record<string, number>> }>;
  /** Когда передовая ударной группировки вышла на рубеж задачи дня. */
  lineTakenAt?: string;
}>;

const DEFAULT_STEP_MINUTES = 10;
const CALC_STEP_MINUTES = 5;
const ACCEPTANCE = 'Принят вариант';
const ECHELON_ENTRY = /^(Второй эшелон \(|Ввод второго эшелона перевыдан)/;

type IntentPayload = Readonly<{
  summary?: string;
  decisions?: readonly Readonly<{ reasons?: readonly string[] }>[];
  planAfter?: Readonly<{ phase?: StrikePlan['phase'] }>;
  memoryAfter?: Readonly<{ mainEffort?: Readonly<{ directionId: string | null; reasons?: readonly string[] }> }>;
}>;

/** Собирает строки хода из фактов журнала по мере их появления: смены фаз плана, ввод эшелона, отходы, основные усилия обороны. */
class TimelineCollector {
  readonly rows: TimelineRow[] = [];
  private seen = 0;
  private phase: StrikePlan['phase'] | null = null;
  private readonly effort = new Map<string, string | null>();
  private readonly keys = new Set<string>();

  constructor(private readonly planSideId: string, private readonly arrow: StrikeArrow, base: OperationState) {
    for (const [sideId, memory] of Object.entries(base.agents ?? {})) {
      if (memory.mainEffort) this.effort.set(sideId, memory.mainEffort.directionId);
    }
  }

  private add(at: string, text: string): string | null {
    const key = `${at}|${text}`;
    if (this.keys.has(key)) return null;
    this.keys.add(key);
    this.rows.push({ at, text });
    return text;
  }

  /** Новые факты журнала; возвращает последнюю добавленную строку. */
  collect(state: OperationState): string | null {
    let last: string | null = null;
    const facts = state.journal;
    for (; this.seen < facts.length; this.seen++) {
      const text = this.fact(state, facts[this.seen]!);
      if (text) last = text;
    }
    return last;
  }

  private fact(state: OperationState, fact: OperationFact): string | null {
    if (fact.type === 'event' && fact.payload.kind === 'WITHDRAWAL') return this.withdrawal(state, fact);
    if (fact.type !== 'agent.intent' || !fact.sideId) return null;
    const payload = fact.payload as IntentPayload;
    let last: string | null = null;
    if (fact.sideId === this.planSideId && payload.planAfter?.phase) {
      const phase = payload.planAfter.phase;
      if (phase !== (this.phase ?? 'PREPARATION')) {
        const note = (payload.summary ?? '').split('. ').find(part => part.length > 0 && !part.startsWith(ACCEPTANCE));
        if (note) last = this.add(fact.at, note) ?? last;
      }
      this.phase = phase;
      for (const row of payload.decisions ?? []) {
        for (const reason of row.reasons ?? []) {
          if (ECHELON_ENTRY.test(reason)) last = this.add(fact.at, reason) ?? last;
        }
      }
    }
    const effort = payload.memoryAfter?.mainEffort;
    if (effort && fact.sideId !== this.planSideId) {
      const before = this.effort.get(fact.sideId);
      this.effort.set(fact.sideId, effort.directionId);
      if (effort.directionId && effort.directionId !== before) {
        const name = state.scenario.directions.find(direction => direction.id === effort.directionId)?.name ?? effort.directionId;
        const reason = effort.reasons?.[0];
        last = this.add(fact.at, `Оборона: основное усилие — ${name} направление${reason ? ` (${reason})` : ''}`) ?? last;
      }
    }
    return last;
  }

  private withdrawal(state: OperationState, fact: OperationFact): string | null {
    const ids = (fact.payload.affectedUnitIds as readonly string[] | undefined) ?? [];
    let last: string | null = null;
    for (const unitId of ids) {
      const unit = state.units[unitId];
      if (!unit || unit.sideId === this.planSideId) continue;
      if (!pointInStrip(unit.position, this.arrow, PLANNING.fires.stripHalfWidthKm)) continue;
      last = this.add(fact.at, `Оборона отходит в полосе удара: ${unit.name}`) ?? last;
    }
    return last;
  }
}

function progressPositions(state: OperationState, sideId: string): Readonly<{ positions: Record<string, readonly [number, number]>; seen: Record<string, readonly [number, number]> }> {
  const positions: Record<string, readonly [number, number]> = {};
  for (const unit of Object.values(state.units)) {
    if (unit.sideId === sideId && unit.personnel.strength > 0) positions[unit.id] = [unit.position[0], unit.position[1]];
  }
  const latest = new Map<string, { at: string; position: readonly [number, number] }>();
  for (const contact of state.knowledge[sideId] ?? []) {
    const prev = latest.get(contact.unitId);
    if (!prev || contact.observedAt > prev.at) latest.set(contact.unitId, { at: contact.observedAt, position: contact.position });
  }
  const seen: Record<string, readonly [number, number]> = {};
  for (const [id, { position }] of latest) seen[id] = [position[0], position[1]];
  return { positions, seen };
}

/**
 * Прогон одного варианта в памяти: форк исходного состояния, принятие плана по стрелке, затем ход сутками с шагом
 * `stepMinutes` и циклами командиров сторон, когда подошёл срок. Позицию командира даёт `posture`.
 * Исходное состояние не меняется. Без ударной группировки прогона нет — возвращаются причины.
 */
export async function runVariant(
  base: OperationState,
  sideId: string,
  arrow: StrikeArrow,
  options: Readonly<{
    hours: number;
    stepMinutes?: number;
    posture: PostureSource;
    onProgress?: (progress: VariantProgress) => void;
  }>,
): Promise<VariantRun> {
  const fork = createPlanningFork(base);
  const accepted = applyStrikePlan(fork, sideId, arrow);
  const start = accepted.state;
  if (accepted.formation.strikeGroup.length === 0) {
    return { start, end: start, formation: accepted.formation, issues: accepted.issues, timeline: [] };
  }

  const stepMinutes = options.stepMinutes ?? DEFAULT_STEP_MINUTES;
  const startMs = Date.parse(start.clock.now);
  const untilMs = Math.min(startMs + options.hours * 3_600_000, Date.parse(start.clock.endAt));
  const collector = new TimelineCollector(sideId, arrow, fork);
  collector.collect(start);

  const alongLine = firstCrossKm(arrow, accepted.formation.dayTaskLine, PLANNING.arrow.minLineDistanceKm) ?? arrowLengthKm(arrow);
  let assaultSnapshot: VariantRun['assaultSnapshot'];
  let lineTakenAt: string | undefined;

  let state = start;
  while (Date.parse(state.clock.now) < untilMs) {
    const before = Date.parse(state.clock.now);
    const next = new Date(Math.min(before + stepMinutes * 60_000, untilMs)).toISOString();
    state = advanceOperation(state, next, CALC_STEP_MINUTES);
    if (Date.parse(state.clock.now) <= before) break;
    for (const side of agentSides(state)) {
      if (!agentCycleDue(state, side)) continue;
      state = applyAgentPlan(state, planAgentCycle(state, side, await options.posture(state, side)));
    }
    const phase = state.strikePlan?.phase;
    if (phase && phase !== 'PREPARATION') {
      if (!assaultSnapshot) {
        const suppression: Record<string, number> = {};
        for (const [unitId, value] of Object.entries(state.defense?.suppression ?? {})) {
          if (state.units[unitId]?.sideId !== sideId) suppression[unitId] = value;
        }
        assaultSnapshot = { at: state.clock.now, suppression };
      }
      if (!lineTakenAt) {
        const lead = accepted.formation.strikeGroup.map(id => state.units[id]).filter(unit => unit !== undefined && unit.personnel.strength > 0);
        if (lead.length > 0 && frontKmOf(arrow, lead) >= alongLine - PLANNING.formation.dayTaskReachedKm) lineTakenAt = state.clock.now;
      }
    }
    const note = collector.collect(state);
    options.onProgress?.({
      arrowId: arrow.id,
      modelAt: state.clock.now,
      fraction: Math.min(1, (Date.parse(state.clock.now) - startMs) / Math.max(1, untilMs - startMs)),
      phase: state.strikePlan?.phase ?? null,
      note,
      ...progressPositions(state, sideId),
    });
  }

  return {
    start, end: state, formation: accepted.formation, issues: accepted.issues, timeline: collector.rows,
    ...(assaultSnapshot ? { assaultSnapshot } : {}), ...(lineTakenAt ? { lineTakenAt } : {}),
  };
}
