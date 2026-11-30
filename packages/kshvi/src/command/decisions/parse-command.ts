import { STAFF_AREAS, type StaffAreaId } from '../command-scenario';
import { ACTION_TYPES, actionTypeById } from './action-types';
import type { DecisionOptions, RejectReason, RiskLevel } from './decision-options';
import type { AreaBounds, DecisionCommand, DecisionGeometry, EscalationReason } from './types';

const ID_RE = /^[\p{L}\p{N}:_.\-]{1,96}$/u;
const ISO_Z_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ESCALATION_REASONS = new Set<EscalationReason>(['DEADLINE', 'CONFLICT', 'OUT_OF_BOUNDS', 'HIGH_LOSSES', 'JUNCTION_THREAT']);
const ACTION_ID_SET = new Set(ACTION_TYPES.map(item => item.id));
const STAFF_AREA_SET = new Set<string>(STAFF_AREAS);
const GEOMETRY_KINDS = new Set(['POINT', 'AREA', 'ROUTE', 'LINE']);
const ROLES = new Set(['COMMANDER', 'STAFF_OFFICER', 'AGENT']);
const RISK_LEVELS = new Set<RiskLevel>(['CAUTIOUS', 'NORMAL', 'BOLD']);
const REJECT_REASONS = new Set<RejectReason>(['OUT_OF_INTENT', 'CONFLICT', 'TOO_RISKY', 'TOO_LATE', 'SUPERSEDED']);

function unknownField(name: string): never {
  throw new Error(`Неизвестное поле «${name}» в команде решения`);
}

function invalid(): never {
  throw new Error('Некорректное тело команды решения');
}

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid();
  return value as Record<string, unknown>;
}

function strictObject(data: Record<string, unknown>, fields: Record<string, unknown>): void {
  for (const key of Object.keys(data)) {
    if (!Object.hasOwn(fields, key)) unknownField(key);
  }
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) invalid();
  return value;
}

function isoDate(value: unknown): string {
  if (typeof value !== 'string' || !ISO_Z_RE.test(value) || !Number.isFinite(Date.parse(value))) invalid();
  return value;
}

function finiteNonNegative(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) invalid();
  return value;
}

function share01(value: unknown): number {
  const n = finiteNonNegative(value);
  if (n > 1) invalid();
  return n;
}

function lonLat(value: unknown): readonly [number, number] {
  if (!Array.isArray(value) || value.length !== 2) invalid();
  const [lon, lat] = value;
  if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) || !Number.isFinite(lat)) invalid();
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) invalid();
  return [lon, lat];
}

function parseOptions(value: unknown): DecisionOptions {
  const row = record(value);
  strictObject(row, { durationMinutes: true, riskLevel: true });
  let durationMinutes: number | null;
  if (row.durationMinutes === null) durationMinutes = null;
  else if (typeof row.durationMinutes === 'number' && Number.isFinite(row.durationMinutes) && row.durationMinutes >= 0) {
    durationMinutes = row.durationMinutes;
  } else {
    throw new Error('Недопустимый срок исполнения решения');
  }
  const riskLevel = row.riskLevel;
  if (typeof riskLevel !== 'string' || !RISK_LEVELS.has(riskLevel as RiskLevel)) {
    throw new Error('Недопустимый уровень риска');
  }
  return { durationMinutes, riskLevel: riskLevel as RiskLevel };
}

function parseRejectReason(value: unknown): RejectReason {
  if (typeof value !== 'string' || !REJECT_REASONS.has(value as RejectReason)) {
    throw new Error('Недопустимая причина отклонения');
  }
  return value as RejectReason;
}

function parseGeometry(value: unknown): DecisionGeometry | null {
  if (value === null) return null;
  const row = record(value);
  strictObject(row, { kind: true, coordinates: true });
  const kind = row.kind;
  if (typeof kind !== 'string' || !GEOMETRY_KINDS.has(kind)) invalid();
  const coordinates = row.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length === 0 || coordinates.length > 64) invalid();
  const points = coordinates.map(lonLat);
  return { kind: kind as DecisionGeometry['kind'], coordinates: points };
}

function parseAssembledBy(value: unknown): Readonly<{ userId: string; role: string; area: StaffAreaId }> {
  const row = record(value);
  strictObject(row, { userId: true, role: true, area: true });
  const role = row.role;
  if (typeof role !== 'string' || !ROLES.has(role)) invalid();
  const area = row.area;
  if (typeof area !== 'string' || !STAFF_AREA_SET.has(area)) invalid();
  return { userId: identifier(row.userId), role, area: area as StaffAreaId };
}

function parseBounds(value: unknown): AreaBounds {
  const row = record(value);
  strictObject(row, { sideId: true, area: true, maxUnitShare: true, maxResourceShare: true, allowedActionTypeIds: true, maxHorizonMinutes: true });
  const area = row.area;
  if (typeof area !== 'string' || !STAFF_AREA_SET.has(area)) invalid();
  const allowed = row.allowedActionTypeIds;
  if (!Array.isArray(allowed)) invalid();
  const allowedActionTypeIds = allowed.map(item => {
    const id = identifier(item);
    if (!ACTION_ID_SET.has(id)) invalid();
    return id;
  });
  const maxHorizonMinutes = row.maxHorizonMinutes;
  if (typeof maxHorizonMinutes !== 'number' || !Number.isInteger(maxHorizonMinutes) || maxHorizonMinutes < 5 || maxHorizonMinutes > 1440) invalid();
  return {
    sideId: identifier(row.sideId),
    area: area as StaffAreaId,
    maxUnitShare: share01(row.maxUnitShare),
    maxResourceShare: share01(row.maxResourceShare),
    allowedActionTypeIds,
    maxHorizonMinutes,
  };
}

function parseDraft(value: unknown): DecisionCommand & { type: 'assemble' } extends never ? never : Extract<DecisionCommand, { type: 'assemble' }>['draft'] {
  const row = record(value);
  const fields: Record<string, unknown> = {
    sectionId: true,
    actionTypeId: true,
    unitIds: true,
    geometry: true,
    startAt: true,
    resourceAmount: true,
    assembledBy: true,
    escalationReasons: true,
    id: true,
    options: true,
  };
  strictObject(row, fields);
  const actionTypeId = identifier(row.actionTypeId);
  if (!actionTypeById(actionTypeId)) invalid();
  const unitIds = row.unitIds;
  if (!Array.isArray(unitIds)) invalid();
  const parsedUnitIds = unitIds.map(identifier);
  const escalationReasons = row.escalationReasons;
  if (!Array.isArray(escalationReasons)) invalid();
  for (const reason of escalationReasons) {
    if (typeof reason !== 'string' || !ESCALATION_REASONS.has(reason as EscalationReason)) invalid();
  }
  let resourceAmount: number | null = null;
  if (row.resourceAmount !== null) resourceAmount = finiteNonNegative(row.resourceAmount);
  const sectionId = identifier(row.sectionId);
  const derivedSideId = sectionId.match(/^sec:([^:]+):/)?.[1];
  if (!derivedSideId) invalid();
  const draft = {
    sideId: derivedSideId,
    sectionId,
    actionTypeId,
    unitIds: parsedUnitIds,
    geometry: parseGeometry(row.geometry),
    startAt: isoDate(row.startAt),
    resourceAmount,
    assembledBy: parseAssembledBy(row.assembledBy),
    escalationReasons: escalationReasons as EscalationReason[],
    ...(row.id !== undefined ? { id: identifier(row.id) } : {}),
    ...(row.options !== undefined ? { options: parseOptions(row.options) } : {}),
  };
  return draft as never;
}

function staffAreas(value: unknown): readonly StaffAreaId[] {
  if (!Array.isArray(value)) invalid();
  return value.map(item => {
    if (typeof item !== 'string' || !STAFF_AREA_SET.has(item)) invalid();
    return item as StaffAreaId;
  });
}

export function parseDecisionCommand(body: unknown): DecisionCommand {
  const row = record(body);
  const type = row.type;
  if (typeof type !== 'string') invalid();
  switch (type) {
    case 'assemble': {
      strictObject(row, { type: true, draft: true });
      return { type: 'assemble', draft: parseDraft(row.draft) };
    }
    case 'propose': {
      strictObject(row, { type: true, decisionId: true, reasons: true });
      const reasons = row.reasons;
      if (!Array.isArray(reasons) || reasons.length === 0) invalid();
      const parsed = reasons.map(item => {
        if (typeof item !== 'string' || !ESCALATION_REASONS.has(item as EscalationReason)) invalid();
        return item as EscalationReason;
      });
      return { type: 'propose', decisionId: identifier(row.decisionId), reasons: parsed };
    }
    case 'accept': {
      strictObject(row, { type: true, decisionId: true });
      return { type: 'accept', decisionId: identifier(row.decisionId) };
    }
    case 'reject': {
      strictObject(row, { type: true, decisionId: true, reason: true });
      return {
        type: 'reject',
        decisionId: identifier(row.decisionId),
        ...(row.reason !== undefined ? { reason: parseRejectReason(row.reason) } : {}),
      };
    }
    case 'return': {
      strictObject(row, { type: true, decisionId: true, bounds: true });
      return { type: 'return', decisionId: identifier(row.decisionId), bounds: parseBounds(row.bounds) };
    }
    case 'setBounds': {
      strictObject(row, { type: true, bounds: true });
      return { type: 'setBounds', bounds: parseBounds(row.bounds) };
    }
    case 'assignAreas': {
      strictObject(row, { type: true, userId: true, areas: true });
      return { type: 'assignAreas', userId: identifier(row.userId), areas: staffAreas(row.areas) };
    }
    default:
      invalid();
  }
}