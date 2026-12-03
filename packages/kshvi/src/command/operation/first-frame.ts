import type { EquipmentHolding } from '../../forces/equipment';
import type { PreparationDraft, ScenarioForce } from '../../scenario/preparation-draft';
import { OPERATION_COEFFICIENTS } from './coefficients';
import type { CommandUnit, Echelon, LonLat, OperationState } from './types';

const { levelAliases, foldedLevels, serviceAliases, equipmentDamagedStates, stockResourceIds } = OPERATION_COEFFICIENTS.firstFrame;
const folded = new Set<string>(foldedLevels);
const damagedStates = new Set<string>(equipmentDamagedStates);

type DraftSlice = Pick<PreparationDraft, 'forces' | 'equipment' | 'command' | 'sides'>;

function allowedSideIds(draft: DraftSlice): Set<string> {
  const fromCommand = draft.command?.sides.map(side => side.sideId) ?? [];
  if (fromCommand.length > 0) return new Set(fromCommand);
  return new Set((draft.sides ?? []).map(side => side.id));
}

function forceName(force: ScenarioForce): string {
  return force.identity.type;
}

function declaredQuantity(force: ScenarioForce): number | null {
  const entry = force.composition.personnel[0];
  if (!entry || typeof entry !== 'object' || entry === null) return null;
  const quantity = (entry as { quantity?: unknown }).quantity;
  return typeof quantity === 'number' && Number.isFinite(quantity) ? quantity : null;
}

function resolveEchelon(level: string): Echelon | null {
  const mapped = (levelAliases as Record<string, Echelon>)[level];
  return mapped ?? null;
}

function resolveService(service: string): CommandUnit['service'] | null {
  const mapped = (serviceAliases as Record<string, CommandUnit['service']>)[service];
  return mapped ?? null;
}

function coordinatesEqual(a: LonLat, b: LonLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function extractPosition(geometry: ScenarioForce['position']['geometry']): LonLat | null {
  if (geometry.status !== 'KNOWN') return null;
  const value = geometry.value as { type?: string; coordinates?: unknown };
  if (!value || typeof value !== 'object') return null;
  if (value.type === 'Point' && Array.isArray(value.coordinates) && value.coordinates.length === 2) {
    const [lon, lat] = value.coordinates;
    if (typeof lon === 'number' && typeof lat === 'number') return [lon, lat];
  }
  if (value.type === 'LineString' && Array.isArray(value.coordinates) && value.coordinates.length > 0) {
    const first = value.coordinates[0];
    if (Array.isArray(first) && first.length === 2) return [first[0] as number, first[1] as number];
  }
  if (value.type === 'Polygon' && Array.isArray(value.coordinates) && Array.isArray(value.coordinates[0])) {
    const ring = value.coordinates[0] as number[][];
    if (ring.length === 0) return null;
    let lon = 0;
    let lat = 0;
    for (const point of ring) {
      if (!Array.isArray(point) || point.length < 2) return null;
      lon += point[0] as number;
      lat += point[1] as number;
    }
    return [lon / ring.length, lat / ring.length];
  }
  return null;
}

function extractRoute(route: ScenarioForce['position']['route'], position: LonLat): readonly LonLat[] | null {
  if (route.status !== 'KNOWN') return null;
  const value = route.value as { type?: string; coordinates?: unknown };
  if (value?.type !== 'LineString' || !Array.isArray(value.coordinates) || value.coordinates.length < 2) return null;
  const points: LonLat[] = [];
  for (const item of value.coordinates) {
    if (!Array.isArray(item) || item.length < 2) return null;
    points.push([item[0] as number, item[1] as number]);
  }
  const start = points.findIndex(point => coordinatesEqual(point, position));
  if (start < 0) return null;
  const tail = points.slice(start + 1);
  return tail.length > 0 ? tail : null;
}

function extractSpeed(movement: ScenarioForce['position']['movement']): number | null {
  if (movement.status !== 'KNOWN') return null;
  const value = (movement.value as { speedKmh?: unknown } | null)?.speedKmh;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readStocks(force: ScenarioForce): Readonly<{ fuelKm: number | null; ammoSalvos: number | null }> {
  let fuelKm: number | null = null;
  let ammoSalvos: number | null = null;
  for (const row of force.supply.stocks) {
    if (!row || typeof row !== 'object') continue;
    const resourceId = (row as { resourceId?: unknown }).resourceId;
    const quantity = (row as { quantity?: unknown }).quantity;
    const unit = (row as { unit?: unknown }).unit;
    if (resourceId === stockResourceIds.fuel && unit === 'km' && typeof quantity === 'number') fuelKm = quantity;
    if (resourceId === stockResourceIds.ammo && unit === 'salvo' && typeof quantity === 'number') ammoSalvos = quantity;
  }
  return { fuelKm, ammoSalvos };
}

function taskMarkerId(force: ScenarioForce): string | null {
  const task = force.position.task;
  if (task.status !== 'KNOWN') return null;
  const markerId = (task.value as { markerId?: unknown } | null)?.markerId;
  return typeof markerId === 'string' ? markerId : null;
}

function isUnitLevel(force: ScenarioForce): boolean {
  return Object.hasOwn(levelAliases, force.identity.organizationalLevel);
}

function isFolded(force: ScenarioForce): boolean {
  return folded.has(force.identity.organizationalLevel);
}

function childrenByParent(forces: readonly ScenarioForce[]): Map<string, ScenarioForce[]> {
  const map = new Map<string, ScenarioForce[]>();
  for (const force of forces) {
    const parentId = force.identity.parentId;
    if (!parentId) continue;
    const siblings = map.get(parentId) ?? [];
    siblings.push(force);
    map.set(parentId, siblings);
  }
  return map;
}

function foldedSubtreeIds(unitId: string, children: Map<string, ScenarioForce[]>): string[] {
  const result: string[] = [];
  const stack = [...(children.get(unitId) ?? [])];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!isFolded(node)) continue;
    result.push(node.id);
    stack.push(...(children.get(node.id) ?? []));
  }
  return result;
}

function resolveUnitParentId(force: ScenarioForce, unitIds: Set<string>, byId: Map<string, ScenarioForce>): string | null {
  let current = force.identity.parentId;
  while (current) {
    if (unitIds.has(current)) return current;
    const parent = byId.get(current);
    if (!parent) return null;
    current = parent.identity.parentId;
  }
  return null;
}

function aggregateEquipment(holdings: readonly EquipmentHolding[]): CommandUnit['equipment'] {
  const totals: Record<string, { ready: number; damaged: number; destroyed: number }> = {};
  for (const holding of holdings) {
    const typeId = holding.equipmentType.id;
    const bucket = totals[typeId] ?? { ready: 0, damaged: 0, destroyed: 0 };
    bucket.ready += holding.stateCounts.SERVICEABLE ?? 0;
    bucket.destroyed += holding.stateCounts.DESTROYED ?? 0;
    for (const state of damagedStates) {
      bucket.damaged += (holding.stateCounts as Record<string, number>)[state] ?? 0;
    }
    totals[typeId] = bucket;
  }
  return totals;
}

function directionByMarker(draft: DraftSlice): Map<string, string> {
  const map = new Map<string, string>();
  for (const objective of draft.command?.objectives ?? []) {
    if (objective.lineMarkerId) map.set(`${objective.sideId}:${objective.lineMarkerId}`, objective.directionId);
  }
  return map;
}

function collectForceIssues(force: ScenarioForce, sides: Set<string>): string[] {
  const name = forceName(force);
  const issues: string[] = [];
  if (extractPosition(force.position.geometry) === null) {
    issues.push(`У силы «${name}» нет известной позиции на исходной карте`);
  }
  if (declaredQuantity(force) === null) {
    issues.push(`У силы «${name}» не задана численность`);
  }
  if (!sides.has(force.identity.sideId)) {
    issues.push(`Сила «${name}» принадлежит стороне «${force.identity.sideId}», которой нет в сценарии проведения`);
  }
  if (!isUnitLevel(force) && !isFolded(force)) {
    issues.push(`У силы «${name}» неизвестный уровень «${force.identity.organizationalLevel}»`);
  }
  if (isUnitLevel(force) && resolveService(force.identity.service) === null) {
    issues.push(`У силы «${name}» неизвестный род войск «${force.identity.service}»`);
  }
  return issues;
}

export function firstFrameIssues(draft: DraftSlice): readonly string[] {
  const sides = allowedSideIds(draft);
  const issues: string[] = [];
  const unitForces = draft.forces.filter(isUnitLevel);

  for (const force of draft.forces) {
    issues.push(...collectForceIssues(force, sides));
  }

  for (const unit of unitForces) {
    const declared = declaredQuantity(unit);
    if (declared === null) continue;
    const children = draft.forces.filter(child => child.identity.parentId === unit.id && isUnitLevel(child));
    const subtotal = children.reduce((sum, child) => sum + (declaredQuantity(child) ?? 0), 0);
    if (subtotal > declared) {
      issues.push(`Численность подчинённых сил превышает численность силы «${forceName(unit)}»`);
    }
  }

  return issues;
}

export function buildFirstFrame(draft: PreparationDraft): Readonly<{
  units: Readonly<Record<string, CommandUnit>>;
  supplyCaps: OperationState['supplyCaps'];
  issues: readonly string[];
}> {
  const issues = [...firstFrameIssues(draft)];
  const sides = allowedSideIds(draft);
  const byId = new Map(draft.forces.map(force => [force.id, force]));
  const children = childrenByParent(draft.forces);
  const unitForces = draft.forces.filter(force => isUnitLevel(force) && collectForceIssues(force, sides).length === 0);
  const unitIds = new Set(unitForces.map(force => force.id));
  const holdingsByForce = new Map<string, EquipmentHolding[]>();
  for (const holding of draft.equipment) {
    const rows = holdingsByForce.get(holding.forceId) ?? [];
    rows.push(holding);
    holdingsByForce.set(holding.forceId, rows);
  }
  const markerDirections = directionByMarker(draft);
  const units: Record<string, CommandUnit> = {};

  for (const force of unitForces) {
    const declared = declaredQuantity(force)!;
    const childUnits = draft.forces.filter(child => child.identity.parentId === force.id && isUnitLevel(child));
    const subtotal = childUnits.reduce((sum, child) => sum + (declaredQuantity(child) ?? 0), 0);
    const remainder = subtotal > declared ? 0 : declared - subtotal;
    if (subtotal > declared) {
      const text = `Численность подчинённых сил превышает численность силы «${forceName(force)}»`;
      if (!issues.includes(text)) issues.push(text);
    }

    const position = extractPosition(force.position.geometry)!;
    const foldedIds = foldedSubtreeIds(force.id, children);
    const equipmentForceIds = [force.id, ...foldedIds];
    const equipmentHoldings = equipmentForceIds.flatMap(id => holdingsByForce.get(id) ?? []);

    const battalionChildren = (children.get(force.id) ?? []).filter(child =>
      child.identity.organizationalLevel === 'BATTALION' && isFolded(child),
    );
    const battalions = battalionChildren.map(child => ({
      id: child.id,
      strengthShare: remainder === 0 ? 0 : Math.min(1, Math.max(0, (declaredQuantity(child) ?? 0) / remainder)),
    }));

    const marker = taskMarkerId(force);
    const directDirection = marker
      ? markerDirections.get(`${force.identity.sideId}:${marker}`) ?? null
      : null;

    units[force.id] = {
      id: force.id,
      sideId: force.identity.sideId,
      echelon: resolveEchelon(force.identity.organizationalLevel)!,
      parentId: resolveUnitParentId(force, unitIds, byId),
      directionId: directDirection,
      name: force.identity.type,
      service: resolveService(force.identity.service)!,
      position,
      origin: position,
      route: extractRoute(force.position.route, position),
      speedKmh: extractSpeed(force.position.movement),
      personnel: { strength: remainder, authorized: remainder, killed: 0, wounded: 0 },
      equipment: aggregateEquipment(equipmentHoldings),
      stocks: readStocks(force),
      morale: null,
      comms: 'CONNECTED',
      activeDecisionId: null,
      battalions,
    };
  }

  const resolvedUnits = { ...units };
  for (const id of Object.keys(resolvedUnits)) {
    const unit = resolvedUnits[id]!;
    if (unit.directionId !== null) continue;
    let parentId = unit.parentId;
    while (parentId) {
      const parent = resolvedUnits[parentId];
      if (!parent) break;
      if (parent.directionId !== null) {
        resolvedUnits[id] = { ...unit, directionId: parent.directionId };
        break;
      }
      parentId = parent.parentId;
    }
  }

  const supplyCaps = Object.fromEntries(
    Object.entries(resolvedUnits).map(([id, unit]) => [id, unit.stocks]),
  ) as OperationState['supplyCaps'];

  return { units: resolvedUnits, supplyCaps, issues };
}

export function subtreeStrength(units: Readonly<Record<string, CommandUnit>>, unitId: string): number {
  const root = units[unitId];
  if (!root) return 0;
  let sum = root.personnel.strength;
  for (const unit of Object.values(units)) {
    if (unit.parentId === unitId) sum += subtreeStrength(units, unit.id);
  }
  return sum;
}