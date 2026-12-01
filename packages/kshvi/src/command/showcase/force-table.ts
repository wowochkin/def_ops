import type { CommandUnit, Echelon } from '../operation/types';

export type ShowcaseForceAnchor =
  | 'left-bank'
  | 'right-bank'
  | 'dam'
  | 'npp'
  | 'crossing-1'
  | 'crossing-2'
  | 'crossing-3';

export type ShowcaseForceRow = Readonly<{
  id: string;
  sideId: 'red' | 'blue';
  parentId: string | null;
  echelon: Echelon;
  service: CommandUnit['service'];
  name: string;
  anchor: ShowcaseForceAnchor;
  offsetKm: readonly [number, number];
}>;

const SERVICE_ROTATION: readonly CommandUnit['service'][] = [
  'GROUND',
  'ARTILLERY',
  'AIR_DEFENSE',
  'MISSILE',
  'DRONES',
  'EW',
  'SPECIAL',
  'LOGISTICS',
  'ENGINEERS',
  'SIGNALS',
  'PROTECTION',
  'AIR',
  'NAVY',
];

function pickService(sideId: 'red' | 'blue', index: number): CommandUnit['service'] {
  const list = sideId === 'blue'
    ? SERVICE_ROTATION
    : SERVICE_ROTATION.filter(item => item !== 'NAVY');
  return list[index % list.length]!;
}

function buildSide(sideId: 'red' | 'blue', bank: ShowcaseForceAnchor): ShowcaseForceRow[] {
  const rows: ShowcaseForceRow[] = [];
  const label = sideId === 'red' ? 'A' : 'B';
  const armyId = `sc-${sideId}-army`;
  rows.push({
    id: armyId,
    sideId,
    parentId: null,
    echelon: 'ARMY',
    service: 'GROUND',
    name: `Армия условных сил ${label}`,
    anchor: bank,
    offsetKm: [0, 0],
  });

  let serviceIndex = 0;
  for (let corps = 1; corps <= 2; corps += 1) {
    const corpsId = `sc-${sideId}-corps-${corps}`;
    rows.push({
      id: corpsId,
      sideId,
      parentId: armyId,
      echelon: 'CORPS',
      service: pickService(sideId, serviceIndex++),
      name: `Корпус ${corps} (${label})`,
      anchor: bank,
      offsetKm: [corps * 6, 4],
    });
    for (let division = 1; division <= 2; division += 1) {
      const divisionId = `sc-${sideId}-c${corps}-div-${division}`;
      rows.push({
        id: divisionId,
        sideId,
        parentId: corpsId,
        echelon: 'DIVISION',
        service: pickService(sideId, serviceIndex++),
        name: `Дивизия ${corps}-${division}`,
        anchor: bank,
        offsetKm: [corps * 8 + division, -2],
      });
      for (let brigade = 1; brigade <= 2; brigade += 1) {
        const brigadeId = `sc-${sideId}-c${corps}-d${division}-brig-${brigade}`;
        rows.push({
          id: brigadeId,
          sideId,
          parentId: divisionId,
          echelon: 'BRIGADE',
          service: pickService(sideId, serviceIndex++),
          name: `Бригада ${corps}-${division}-${brigade}`,
          anchor: bank,
          offsetKm: [division * 3 + brigade, 6],
        });
        const regimentId = `sc-${sideId}-c${corps}-d${division}-b${brigade}-reg`;
        rows.push({
          id: regimentId,
          sideId,
          parentId: brigadeId,
          echelon: 'REGIMENT',
          service: pickService(sideId, serviceIndex++),
          name: `Полк ${corps}-${division}-${brigade}`,
          anchor: bank,
          offsetKm: [brigade, -3],
        });
      }
    }
  }

  rows.push({
    id: `sc-${sideId}-dam-grp`,
    sideId,
    parentId: armyId,
    echelon: 'BRIGADE',
    service: 'ENGINEERS',
    name: `Инженерная группа (${label})`,
    anchor: 'dam',
    offsetKm: [1.5, 0],
  });
  rows.push({
    id: `sc-${sideId}-npp-grp`,
    sideId,
    parentId: armyId,
    echelon: 'REGIMENT',
    service: 'PROTECTION',
    name: `Охрана станции (${label})`,
    anchor: 'npp',
    offsetKm: [0, 2],
  });
  rows.push({
    id: `sc-${sideId}-cross-grp`,
    sideId,
    parentId: armyId,
    echelon: 'REGIMENT',
    service: 'SPECIAL',
    name: `Группа у переправы (${label})`,
    anchor: sideId === 'red' ? 'crossing-1' : 'crossing-2',
    offsetKm: [0, 0],
  });

  return rows;
}

export const SHOWCASE_FORCE_TABLE: readonly ShowcaseForceRow[] = [
  ...buildSide('red', 'left-bank'),
  ...buildSide('blue', 'right-bank'),
];