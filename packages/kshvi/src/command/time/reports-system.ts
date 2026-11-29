import type { StaffAreaId } from '../command-scenario';
import type { CommandUnit, CommsState, OperationEvent, OperationState, OperationSystem, Report, StepContext } from '../operation/types';
import { COMMAND_FLOW } from './coefficients';
import { pickEventUnit } from './event-apply';
import { buildCommandEventTemplates } from './event-templates';
import { ensureFlow } from './flow-state';
import { escalationIntensityAt } from './profile';

const coeffs = COMMAND_FLOW.reports;

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

function sumReady(unit: CommandUnit): number {
  let total = 0;
  for (const holding of Object.values(unit.equipment)) total += holding.ready;
  return total;
}

function sumDamaged(unit: CommandUnit): number {
  let total = 0;
  for (const holding of Object.values(unit.equipment)) total += holding.damaged;
  return total;
}

function areaFacts(state: OperationState, area: StaffAreaId, unit: CommandUnit | null): Report['facts'] {
  switch (area) {
    case 'DIRECTIONS':
      return [
        { label: 'Личный состав в строю', value: unit?.personnel.strength ?? null, unit: 'чел.' },
        { label: 'Потери убитыми и ранеными', value: unit ? unit.personnel.killed + unit.personnel.wounded : null, unit: 'чел.' },
      ];
    case 'INTELLIGENCE': {
      const sideId = unit?.sideId;
      const count = sideId ? (state.knowledge[sideId]?.length ?? 0) : null;
      return [{ label: 'Обнаруженных целей противника', value: count, unit: 'ед.' }];
    }
    case 'FIRES':
      return [{ label: 'Боекомплект', value: unit?.stocks.ammoSalvos ?? null, unit: 'залп' }];
    case 'AIR_AND_AIR_DEFENSE':
      return [{ label: 'Исправная техника', value: unit ? sumReady(unit) : null, unit: 'ед.' }];
    case 'DRONES_AND_EW':
    case 'COMMUNICATIONS':
      return [{ label: 'Связь с подразделением', value: unit?.comms ?? null, unit: null }];
    case 'LOGISTICS':
      return [{ label: 'Запас хода', value: unit?.stocks.fuelKm ?? null, unit: 'км' }];
    case 'ENGINEERING_AND_PROTECTION':
      return [{ label: 'Повреждённая техника', value: unit ? sumDamaged(unit) : null, unit: 'ед.' }];
    default:
      return [];
  }
}

export function reportFactsFor(state: OperationState, area: StaffAreaId, unit: CommandUnit | null): Report['facts'] {
  return areaFacts(state, area, unit);
}

function neighborComms(comms: CommsState): CommsState {
  if (comms === 'CONNECTED') return 'DEGRADED';
  if (comms === 'DEGRADED') return 'LOST';
  return 'DEGRADED';
}

function lagMinutes(ctx: StepContext, comms: CommsState): number {
  const base = coeffs.lagMinutes[comms];
  const u = ctx.rng.next('report.lag');
  return base * (1 - coeffs.lagJitter + 2 * coeffs.lagJitter * u);
}

function shiftNumericFacts(facts: Report['facts'], ctx: StepContext): Report['facts'] {
  const { min, max } = coeffs.contradictionDeviation;
  return facts.map(fact => {
    if (typeof fact.value !== 'number') return fact;
    const sign = ctx.rng.next('report.twin') < 0.5 ? -1 : 1;
    const frac = min + (max - min) * ctx.rng.next('report.twin');
    const shifted = Math.round(fact.value * (1 + sign * frac) * 1000) / 1000;
    return { ...fact, value: shifted };
  });
}

function shiftStringFacts(facts: Report['facts']): Report['facts'] {
  return facts.map(fact => {
    if (typeof fact.value !== 'string') return fact;
    return { ...fact, value: neighborComms(fact.value as CommsState) };
  });
}

function twinLagMinutes(ctx: StepContext): number {
  const { min, max } = coeffs.twinLagMinutes;
  return min + (max - min) * ctx.rng.next('report.twin');
}

type ReportDraft = Readonly<{
  sideId: string;
  area: StaffAreaId;
  at: string;
  severity: Report['severity'];
  kind: string;
  facts: Report['facts'];
  unitIds: readonly string[];
  forceContradiction: boolean;
}>;

function eventUnit(state: OperationState, sideId: string, event: OperationEvent): CommandUnit | null {
  for (const id of event.affectedUnitIds) {
    const unit = state.units[id];
    if (unit?.sideId === sideId) return unit;
  }
  return pickEventUnit(state, sideId, event.areaId, event.id);
}

function eventKind(state: OperationState, event: OperationEvent): string {
  const templates = buildCommandEventTemplates(state.scenario);
  const key = event.templateId ?? event.kind;
  return templates.find(item => item.templateId === key)?.title ?? event.kind;
}

function makeReportId(sessionId: string, serial: number): string {
  return `rep-${sessionId}-${serial}`;
}

function emitReport(ctx: StepContext, state: OperationState, report: Report): void {
  ctx.emit({
    at: state.clock.now,
    type: 'report',
    sideId: report.sideId,
    payload: { report, pending: Date.parse(report.receivedAt) > Date.parse(state.clock.now) },
  });
}

function materializeReports(
  state: OperationState,
  ctx: StepContext,
  drafts: readonly ReportDraft[],
  serialStart: number,
): { reports: Report[]; nextSerial: number } {
  const intensity = escalationIntensityAt(state.scenario.escalation, state.clock.now);
  const threshold = coeffs.contradictionProbability * (coeffs.intensityOffset + intensity);
  const reports: Report[] = [];
  let serial = serialStart;

  for (const draft of drafts) {
    const unit = draft.unitIds[0] ? state.units[draft.unitIds[0]] ?? null : null;
    const lag = lagMinutes(ctx, unit?.comms ?? 'CONNECTED');
    const receivedAt = addMinutes(draft.at, lag);
    const id = makeReportId(state.sessionId, serial);
    serial += 1;

    let report: Report = {
      id,
      sideId: draft.sideId,
      area: draft.area,
      at: draft.at,
      receivedAt,
      severity: draft.severity,
      kind: draft.kind,
      facts: draft.facts,
      unitIds: draft.unitIds,
      contradictsReportId: null,
      isFalse: false,
    };

    const contradiction = ctx.rng.next('report.contradiction');
    if (draft.forceContradiction || contradiction < threshold) {
      const twinReceivedAt = addMinutes(receivedAt, twinLagMinutes(ctx));
      const twinId = makeReportId(state.sessionId, serial);
      serial += 1;
      const hasString = report.facts.some(fact => typeof fact.value === 'string');
      const twinFacts = hasString ? shiftStringFacts(report.facts) : shiftNumericFacts(report.facts, ctx);
      const firstFalse = ctx.rng.next('report.false') < 0.5;
      const twin: Report = {
        id: twinId,
        sideId: report.sideId,
        area: report.area,
        at: report.at,
        receivedAt: twinReceivedAt,
        severity: report.severity,
        kind: report.kind,
        facts: twinFacts,
        unitIds: report.unitIds,
        contradictsReportId: report.id,
        isFalse: !firstFalse,
      };
      report = { ...report, isFalse: firstFalse };
      reports.push(report, twin);
    } else {
      reports.push(report);
    }
  }

  return { reports, nextSerial: serial };
}

function deliverReports(
  state: OperationState,
  pendingReports: readonly Report[],
  incoming: readonly Report[],
): { state: OperationState; pendingReports: readonly Report[] } {
  const nowMs = Date.parse(state.clock.now);
  const merged = [...pendingReports, ...incoming].sort(
    (a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt) || a.id.localeCompare(b.id),
  );
  const stillPending: Report[] = [];
  const deliver: Report[] = [];
  for (const item of merged) {
    if (Date.parse(item.receivedAt) <= nowMs) deliver.push(item);
    else stillPending.push(item);
  }
  let reports = { ...state.reports };
  for (const item of deliver) {
    reports = { ...reports, [item.sideId]: [...(reports[item.sideId] ?? []), item] };
  }
  return { state: { ...state, reports }, pendingReports: stillPending };
}

export const REPORTS_SYSTEM: OperationSystem = {
  id: 'reports',
  step(state, ctx) {
    if (state.status === 'COMPLETED') return ensureFlow(state);
    const withFlow = ensureFlow(state);
    const flow = withFlow.flow!;
    const intensity = escalationIntensityAt(withFlow.scenario.escalation, withFlow.clock.now);

    const drafts: ReportDraft[] = [];

    const stepEvents = [...withFlow.events]
      .filter(event => event.tick === withFlow.clock.tick)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));

    for (const event of stepEvents) {
      for (const sideId of event.sideIds) {
        const unit = eventUnit(withFlow, sideId, event);
        drafts.push({
          sideId,
          area: event.areaId,
          at: event.at,
          severity: event.severity,
          kind: eventKind(withFlow, event),
          facts: reportFactsFor(withFlow, event.areaId, unit),
          unitIds: unit ? [unit.id] : [],
          forceContradiction: event.payload.forceContradiction === true,
        });
      }
    }

    let accumulators = { ...flow.reportAccumulators };
    let serial = flow.reportSerial;

    for (const side of withFlow.scenario.sides) {
      for (const area of withFlow.scenario.staffAreas) {
        const key = `${side.sideId}/${area}`;
        const rate = Math.max(
          coeffs.minPerAreaPerOperationalHour,
          coeffs.perAreaPerOperationalHourBase * (coeffs.intensityOffset + intensity),
        );
        let acc = (accumulators[key] ?? 0) + rate * ctx.dtMinutes / 60;
        while (acc >= 1) {
          acc -= 1;
          const unit = pickEventUnit(withFlow, side.sideId, area, `bg-${serial}`);
          serial += 1;
          drafts.push({
            sideId: side.sideId,
            area,
            at: withFlow.clock.now,
            severity: 'ROUTINE',
            kind: 'Доклад о состоянии области',
            facts: unit
              ? reportFactsFor(withFlow, area, unit)
              : [{ label: 'Состояние области', value: null, unit: null }],
            unitIds: unit ? [unit.id] : [],
            forceContradiction: false,
          });
        }
        accumulators = { ...accumulators, [key]: acc };
      }
    }

    const { reports: created, nextSerial } = materializeReports(withFlow, ctx, drafts, serial);
    for (const report of created) emitReport(ctx, withFlow, report);

    const nextFlow = {
      ...flow,
      reportAccumulators: accumulators,
      reportSerial: nextSerial,
    };
    const delivered = deliverReports(withFlow, nextFlow.pendingReports, created);
    return {
      ...delivered.state,
      flow: { ...nextFlow, pendingReports: delivered.pendingReports },
    };
  },
};