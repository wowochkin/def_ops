import type { SideProjection } from '@def-ops/kshvi/command';
import type { BarDatum } from './charts/BarChart';

export type DirectionAggregate = Readonly<{
  directionId: string;
  name: string;
  strength: number;
  authorized: number;
  killed: number;
  wounded: number;
  moraleKnown: number | null;
  moraleKnownShare: number;
  commsConnected: number;
  commsDegraded: number;
  commsLost: number;
  fuelKmMin: number | null;
  ammoSalvosMin: number | null;
}>;

export function aggregateByDirection(
  units: SideProjection['ownUnits'],
  directions: SideProjection['directions'],
): readonly DirectionAggregate[] {
  const names = new Map(directions.map(item => [item.id, item.name]));
  const buckets = new Map<string, SideProjection['ownUnits']>();

  for (const unit of units) {
    const key = unit.directionId ?? '__none__';
    const list = [...(buckets.get(key) ?? []), unit];
    buckets.set(key, list);
  }

  const keys = [...buckets.keys()].sort((a, b) => {
    const labelA = a === '__none__' ? 'zzz' : (names.get(a) ?? a);
    const labelB = b === '__none__' ? 'zzz' : (names.get(b) ?? b);
    return labelA.localeCompare(labelB, 'ru');
  });

  return keys.map((directionId) => {
    const group = buckets.get(directionId)!;
    let strength = 0;
    let authorized = 0;
    let killed = 0;
    let wounded = 0;
    let knownStrength = 0;
    let moraleWeighted = 0;
    let commsConnected = 0;
    let commsDegraded = 0;
    let commsLost = 0;
    let fuelKmMin: number | null = null;
    let ammoSalvosMin: number | null = null;

    for (const unit of group) {
      strength += unit.personnel.strength;
      authorized += unit.personnel.authorized;
      killed += unit.personnel.killed;
      wounded += unit.personnel.wounded;

      if (unit.morale !== null) {
        knownStrength += unit.personnel.strength;
        moraleWeighted += unit.morale * unit.personnel.strength;
      }

      if (unit.comms === 'CONNECTED') commsConnected += 1;
      if (unit.comms === 'DEGRADED') commsDegraded += 1;
      if (unit.comms === 'LOST') commsLost += 1;

      if (unit.stocks.fuelKm !== null) {
        fuelKmMin = fuelKmMin === null ? unit.stocks.fuelKm : Math.min(fuelKmMin, unit.stocks.fuelKm);
      }
      if (unit.stocks.ammoSalvos !== null) {
        ammoSalvosMin = ammoSalvosMin === null ? unit.stocks.ammoSalvos : Math.min(ammoSalvosMin, unit.stocks.ammoSalvos);
      }
    }

    const moraleKnown = knownStrength > 0 ? Math.round((moraleWeighted / knownStrength) * 10) / 10 : null;
    const moraleKnownShare = strength > 0 ? knownStrength / strength : 0;

    return {
      directionId,
      name: directionId === '__none__' ? 'Без направления' : (names.get(directionId) ?? directionId),
      strength,
      authorized,
      killed,
      wounded,
      moraleKnown,
      moraleKnownShare,
      commsConnected,
      commsDegraded,
      commsLost,
      fuelKmMin,
      ammoSalvosMin,
    };
  });
}

export function equipmentByType(
  units: SideProjection['ownUnits'],
): readonly Readonly<{ type: string; ready: number; damaged: number; destroyed: number }>[] {
  const map = new Map<string, { ready: number; damaged: number; destroyed: number }>();

  for (const unit of units) {
    for (const [type, row] of Object.entries(unit.equipment)) {
      const item = map.get(type) ?? { ready: 0, damaged: 0, destroyed: 0 };
      item.ready += row.ready;
      item.damaged += row.damaged;
      item.destroyed += row.destroyed;
      map.set(type, item);
    }
  }

  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'ru'))
    .map(([type, totals]) => ({ type, ...totals }));
}

const MS_PER_MIN = 60_000;

export function contactAgeBuckets(
  contacts: SideProjection['contacts'],
  nowAt: string,
): readonly BarDatum[] {
  const now = Date.parse(nowAt);
  const buckets = [
    { label: '0–15 мин', min: 0, max: 15, count: 0 },
    { label: '15–60 мин', min: 15, max: 60, count: 0 },
    { label: '1–3 ч', min: 60, max: 180, count: 0 },
    { label: '3–12 ч', min: 180, max: 720, count: 0 },
    { label: '>12 ч', min: 720, max: Infinity, count: 0 },
  ];

  for (const contact of contacts) {
    const ageMin = (now - Date.parse(contact.observedAt)) / MS_PER_MIN;
    for (const bucket of buckets) {
      if (ageMin >= bucket.min && ageMin < bucket.max) {
        bucket.count += 1;
        break;
      }
    }
  }

  return buckets.map(bucket => ({ label: bucket.label, value: bucket.count }));
}

export function contactConfidenceBuckets(contacts: SideProjection['contacts']): readonly BarDatum[] {
  const buckets = [
    { label: '0–25 %', min: 0, max: 25, count: 0 },
    { label: '25–50 %', min: 25, max: 50, count: 0 },
    { label: '50–75 %', min: 50, max: 75, count: 0 },
    { label: '75–100 %', min: 75, max: 100.0001, count: 0 },
  ];

  for (const contact of contacts) {
    const confidence = contact.confidence * 100;
    for (const bucket of buckets) {
      if (confidence >= bucket.min && confidence < bucket.max) {
        bucket.count += 1;
        break;
      }
    }
  }

  return buckets.map(bucket => ({ label: bucket.label, value: bucket.count }));
}