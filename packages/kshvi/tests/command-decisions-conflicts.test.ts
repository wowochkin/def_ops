import { describe, expect, it } from 'vitest';
import { detectConflicts } from '../src/command';
import { decisionOperation, draftOf } from './helpers/command-decisions-fixture';

const area = { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] } as const;
const route = (lat: number) => ({ kind: 'ROUTE', coordinates: [[30, lat], [30.5, lat]] }) as const;
const state = decisionOperation();
const at = (list: ReturnType<typeof draftOf>[]) => ({ ...state, decisions: Object.fromEntries(list.map(item => [item.id, item])) });

describe('столкновения', () => {
  it('два офицера собирают одну часть — оба черновика видят друг друга по UNITS', () => {
    const a = draftOf({ id: 'a', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' } });
    const b = draftOf({ id: 'b', sectionId: 's', actionTypeId: 'cover-flank', unitIds: ['r-n1', 'r-n2'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'DIRECTIONS' } });
    expect(detectConflicts(at([a, b]), a)).toEqual([{ otherId: 'b', kinds: ['UNITS'] }]);
    expect(detectConflicts(at([a, b]), b)).toEqual([{ otherId: 'a', kinds: ['UNITS'] }]);
  });
  it('один ракетный запас на два удара — RESOURCE; влезают оба — нет', () => {
    const strike = (id: string, amount: number) => draftOf({ id, sectionId: 's', actionTypeId: 'missile-strike-node', unitIds: [], resourceAmount: amount, geometry: { kind: 'POINT', coordinates: [[31, 50]] } });
    expect(detectConflicts(at([strike('m1', 6), strike('m2', 6)]), strike('m1', 6)).map(item => item.kinds)).toEqual([['RESOURCE']]);
    expect(detectConflicts(at([strike('m1', 4), strike('m2', 4)]), strike('m1', 4))).toEqual([]);
  });
  it('одно небо: два вылета над близкими районами в одно окно — SKY; далеко — нет', () => {
    const sortie = (id: string, g: typeof area) => draftOf({ id, sectionId: 's', actionTypeId: 'combat-air-patrol', unitIds: [], resourceAmount: 1, geometry: g });
    const far = { kind: 'AREA', coordinates: [[40, 50], [40.1, 50], [40.1, 50.1]] } as const;
    expect(detectConflicts(at([sortie('s1', area), sortie('s2', area)]), sortie('s1', area)).map(item => item.kinds)).toEqual([['SKY']]);
    expect(detectConflicts(at([sortie('s1', area), sortie('s2', far as unknown as typeof area)]), sortie('s1', area))).toEqual([]);
  });
  it('одна дорога: два маршрута в километре — ROAD', () => {
    const convoy = (id: string, lat: number) => draftOf({ id, sectionId: 's', actionTypeId: 'supply-convoy', unitIds: [], resourceAmount: 10, geometry: route(lat) });
    expect(detectConflicts(at([convoy('c1', 50), convoy('c2', 50.005)]), convoy('c1', 50)).map(item => item.kinds)).toEqual([['ROAD']]);
    expect(detectConflicts(at([convoy('c1', 50), convoy('c2', 50.5)]), convoy('c1', 50))).toEqual([]);
  });
  it('не сравниваются: отклонённые, чужая сторона, типовые варианты, действующие решения', () => {
    const me = draftOf({ id: 'a', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'] });
    const others = [
      draftOf({ id: 'r', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], status: 'REJECTED' }),
      draftOf({ id: 'e', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], sideId: 'blue' }),
      draftOf({ id: 't', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], assembledBy: { userId: 'system:typical', role: 'AGENT', area: 'DIRECTIONS' } }),
      draftOf({ id: 'st', sectionId: 's', actionTypeId: 'attack', unitIds: ['r-n1'], status: 'EXECUTING', assembledBy: { userId: 'system:standing', role: 'AGENT', area: 'DIRECTIONS' } }),
    ];
    expect(detectConflicts(at([me, ...others]), me)).toEqual([]);
  });
});