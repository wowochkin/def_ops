import type { EventTemplate } from '../../../../kshvi-events/src/model/event-template';
import type { CreatedAutonomyEvent, ScheduleIntervalResult, SchedulerRuntimeState } from '../../../../kshvi-events/src/scheduler/candidate-trace';
import { fixedOperationalIntervals, scheduleOperationalRange } from '../../../../kshvi-events/src/scheduler/interval-scheduler';
import { canonicalHash } from '../../../../kshvi-events/src/scheduler/weighted-choice';
import type { StaffAreaId } from '../command-scenario';
import type { OperationEvent, OperationState, OperationSystem, StepContext } from '../operation/types';
import { areaLoadWeights } from './area-load';
import { COMMAND_FLOW } from './coefficients';
import { AREA_MARK, applyOperationEvent, buildEventChanges, pickEventUnit } from './event-apply';
import { autonomousIncident, pruneAutonomousIncidents } from './autonomous-impact';
import { AREA_EVENT_CATEGORY, autonomousImpactOf, buildCommandEventTemplates } from './event-templates';
import { ensureFlow } from './flow-state';
import { commandModeProfile, escalationIntensityAt, reactionFactor } from './profile';
import type { EventSeverity } from './types';

function severityFromCost(cost: number): EventSeverity {
  if (cost >= 3) return 'CRITICAL';
  if (cost >= 2) return 'IMPORTANT';
  return 'ROUTINE';
}

function operationalAt(startAt: string, second: number): string {
  return new Date(Date.parse(startAt) + second * 1000).toISOString();
}

function eventOperationalAt(startAt: string, intervalStartSecond: number, eventId: string): string {
  const fraction = Number.parseInt(canonicalHash(eventId).slice(0, 8), 16) / 0xffffffff;
  const offsetSec = Math.floor(300 * fraction);
  return operationalAt(startAt, intervalStartSecond + offsetSec);
}

function pruneSchedulerState(state: SchedulerRuntimeState, toSecond: number): SchedulerRuntimeState {
  const cutoff = toSecond - COMMAND_FLOW.events.occurrenceRetentionMinutes * 60;
  return { ...state, occurrences: state.occurrences.filter(item => item.operationalSecond >= cutoff) };
}

function traceHashes(result: ScheduleIntervalResult): Readonly<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const trace of result.traces) {
    for (const event of trace.createdEvents) {
      map[event.eventId] = trace.controlHash;
    }
  }
  return map;
}

function templateById(templates: readonly EventTemplate[]): Readonly<Record<string, EventTemplate>> {
  return Object.fromEntries(templates.map(template => [template.templateId, template]));
}

function applyCreatedEvent(
  state: OperationState,
  created: CreatedAutonomyEvent,
  intervalStartSecond: number,
  templates: Readonly<Record<string, EventTemplate>>,
  traceHash: string,
): OperationState {
  const template = templates[created.templateId];
  const areaId = created.target.areaId as StaffAreaId;
  const sideId = created.target.sideId;
  const severity = severityFromCost(template?.severity.cost ?? 1);
  const at = eventOperationalAt(state.clock.startAt, intervalStartSecond, created.eventId);
  const impact = autonomousImpactOf(created.templateId);
  const incident = impact ? autonomousIncident(state, { eventId: created.eventId, sideId, area: areaId, impact, at }) : null;
  if (incident) {
    // Воздействие на местности: запись ставится в очередь вводных и срабатывает тем же кодом в этом же шаге.
    const event: OperationEvent = {
      id: created.eventId,
      kind: created.templateId,
      at,
      sideIds: [sideId],
      payload: {
        eventId: created.eventId, kind: created.templateId, areaId, severity, affectedUnitIds: [],
        templateId: created.templateId, parameters: created.parameters, traceHash,
        incidentKind: incident.incidentKind, incidentId: incident.id, point: incident.point,
      },
      tick: state.clock.tick,
      templateId: created.templateId,
      areaId,
      directionId: null,
      severity,
      affectedUnitIds: [],
      changes: [],
      mark: { layer: AREA_MARK[areaId].layer, position: [incident.point[0], incident.point[1]], radiusKm: AREA_MARK[areaId].radiusKm, label: template?.title ?? created.templateId },
      causeEventIds: [...created.causeEventIds],
    };
    const queued: OperationState = { ...state, modernWar: { ...state.modernWar!, scripted: [...pruneAutonomousIncidents(state.modernWar!.scripted, at), incident] } };
    return applyOperationEvent(queued, event);
  }
  const unit = pickEventUnit(state, sideId, areaId, created.eventId);
  const built = unit ? buildEventChanges(unit, template!, created.parameters) : { changes: [], mark: null };
  const basePayload: Record<string, unknown> = {
    eventId: created.eventId,
    kind: created.templateId,
    areaId,
    severity,
    affectedUnitIds: unit ? [unit.id] : [],
    templateId: created.templateId,
    parameters: created.parameters,
    traceHash,
  };
  if (created.templateId.includes('int-false-position')) {
    basePayload.forceContradiction = true;
  }
  const event: OperationEvent = {
    id: created.eventId,
    kind: created.templateId,
    at,
    sideIds: [sideId],
    payload: basePayload,
    tick: state.clock.tick,
    templateId: created.templateId,
    areaId,
    directionId: unit?.directionId ?? null,
    severity,
    affectedUnitIds: unit ? [unit.id] : [],
    changes: [...built.changes],
    mark: built.mark,
    causeEventIds: [...created.causeEventIds],
  };
  return applyOperationEvent(state, event);
}

export const SCHEDULER_SYSTEM: OperationSystem = {
  id: 'scheduler',
  step(state, ctx: StepContext) {
    // В просчёте вперёд случайные события не разыгрываются: они непредсказуемы, а их розыгрыш — большая часть счёта.
    if (state.status === 'COMPLETED' || state.lookAhead) return state;
    const withFlow = ensureFlow(state);
    const flow = withFlow.flow!;
    const startMs = Date.parse(withFlow.clock.startAt);
    const toSecond = Math.floor((Date.parse(withFlow.clock.now) - startMs) / 1000);
    const intervals = fixedOperationalIntervals(flow.schedulerCursorSecond, toSecond, 5);
    if (intervals.length === 0) return withFlow;

    const templates = buildCommandEventTemplates(withFlow.scenario);
    const templateMap = templateById(templates);
    const categories = [...new Set(withFlow.scenario.staffAreas.map(area => AREA_EVENT_CATEGORY[area]))];
    let current = withFlow;
    let schedulerState = flow.scheduler;
    let cursorSecond = flow.schedulerCursorSecond;

    for (const interval of intervals) {
      const midAt = operationalAt(withFlow.clock.startAt, Math.floor((interval.startSecond + interval.endSecond) / 2));
      const intensity = escalationIntensityAt(current.scenario.escalation, midAt);
      const sideFactors = Object.fromEntries(
        current.scenario.sides.map(side => [side.sideId, reactionFactor(current, side.sideId, midAt)]),
      );
      const profile = commandModeProfile(flow.autonomy, { intensity, sideFactors });
      const targets = current.scenario.sides.flatMap(side =>
        current.scenario.staffAreas.map(area => ({
          sideId: side.sideId,
          areaId: area,
          weight: areaLoadWeights(current, side.sideId)[area as StaffAreaId],
        })),
      );
      const range = scheduleOperationalRange({
        fromSecond: interval.startSecond,
        toSecond: interval.endSecond,
        profile,
        templates,
        state: schedulerState,
        targets,
        categories,
        seed: ctx.rng.state().seed,
        branchId: current.sessionId,
        snapshotHash: current.sessionId,
        templateSetVersion: COMMAND_FLOW.templateSetVersion,
      });
      const result = range.results[0];
      if (!result) continue;
      schedulerState = pruneSchedulerState(range.state, toSecond);
      const hashes = traceHashes(result);

      const ordered = [...result.createdEvents].sort((left, right) => {
        const atLeft = eventOperationalAt(current.clock.startAt, interval.startSecond, left.eventId);
        const atRight = eventOperationalAt(current.clock.startAt, interval.startSecond, right.eventId);
        return atLeft.localeCompare(atRight) || left.eventId.localeCompare(right.eventId);
      });

      for (const created of ordered) {
        const traceHash = hashes[created.eventId] ?? result.trace.controlHash;
        current = applyCreatedEvent(current, created, interval.startSecond, templateMap, traceHash);
        const event = current.events[current.events.length - 1]!;
        ctx.emit({
          at: event.at,
          type: 'event',
          sideId: created.target.sideId,
          payload: {
            ...event.payload,
            changes: event.changes,
            mark: event.mark,
            directionId: event.directionId,
          },
        });
      }

      ctx.emit({
        at: current.clock.now,
        type: 'random',
        sideId: null,
        payload: {
          purpose: 'scheduler.interval',
          seed: ctx.rng.state().seed,
          intervalIndex: interval.index,
          controlHash: result.trace.controlHash,
          createdEventIds: result.createdEvents.map(item => item.eventId),
        },
      });
      cursorSecond = interval.endSecond;
    }

    return {
      ...current,
      flow: { ...flow, scheduler: schedulerState, schedulerCursorSecond: cursorSecond },
    };
  },
};