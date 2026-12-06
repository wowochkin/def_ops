import { describe, expect, it } from 'vitest';
import { distanceKm, ensureFlow, offsetKm } from '../src/command';
import type { LonLat, OperationState } from '../src/command';
import {
  PLANNING, arrowLengthKm, dayTaskLine, distanceAlongArrowKm, distanceFromArrowKm, firstCrossKm, pointInStrip, stripPolygon,
  validateArrows, type StrikeArrow,
} from '../src/command/planning';
import { pointInPolygon } from '../src/command/operation/geo';
import { fixtureOperation, withUnit } from './helpers/command-operation-fixture';

const arrow = (id: string, points: readonly LonLat[]): StrikeArrow => ({ id, label: id, points });
// Красные части стоят около [30.0..30.02, 50.0]; 0,1° долготы на этой широте ≈ 7,1 км.
const EAST = arrow('a', [[30.02, 50.0], [30.12, 50.0]]);

function withLines(state: OperationState, lines: Record<string, readonly LonLat[]>): OperationState {
  const withFlow = ensureFlow(state);
  return { ...withFlow, flow: { ...withFlow.flow!, objectiveLines: lines } };
}

describe('геометрия стрелки', () => {
  it('arrowLengthKm: сумма звеньев', () => {
    const bent = arrow('b', [[30.0, 50.0], [30.0, 50.045], [30.07, 50.045]]);
    const expected = distanceKm([30.0, 50.0], [30.0, 50.045]) + distanceKm([30.0, 50.045], [30.07, 50.045]);
    expect(arrowLengthKm(bent)).toBeCloseTo(expected, 6);
    expect(arrowLengthKm(arrow('p', [[30, 50]]))).toBe(0);
  });

  it('pointInStrip: внутри полосы и вне её, в том числе за концом', () => {
    expect(pointInStrip([30.07, 50.01], EAST, 3)).toBe(true);
    expect(pointInStrip([30.07, 50.04], EAST, 3)).toBe(false);
    expect(pointInStrip([30.2, 50.0], EAST, 3)).toBe(false);
    expect(pointInStrip([30.12, 50.0], EAST, 0)).toBe(true);
  });

  it('distanceAlongArrowKm: проекция точки на ломаную', () => {
    expect(distanceAlongArrowKm(EAST, [30.02, 50.0])).toBeCloseTo(0, 3);
    const half = arrowLengthKm(EAST) / 2;
    expect(distanceAlongArrowKm(EAST, [30.07, 50.02])).toBeCloseTo(half, 1);
    expect(distanceAlongArrowKm(EAST, [30.5, 50.0])).toBeCloseTo(arrowLengthKm(EAST), 3);
    const bent = arrow('b', [[30.0, 50.0], [30.0, 50.045], [30.07, 50.045]]);
    const first = distanceKm([30.0, 50.0], [30.0, 50.045]);
    expect(distanceAlongArrowKm(bent, [30.035, 50.05])).toBeCloseTo(first + distanceKm([30.0, 50.045], [30.035, 50.045]), 1);
  });

  it('distanceFromArrowKm: боковое удаление от ломаной', () => {
    expect(distanceFromArrowKm(EAST, [30.07, 50.0])).toBeCloseTo(0, 3);
    expect(distanceFromArrowKm(EAST, [30.07, 50.02])).toBeCloseTo(distanceKm([30.07, 50.0], [30.07, 50.02]), 1);
    expect(distanceFromArrowKm(EAST, [29.92, 50.0])).toBeCloseTo(distanceKm([29.92, 50.0], [30.02, 50.0]), 1);
  });

  it('stripPolygon: охватывает точки полосы и не охватывает чужие', () => {
    const polygon = stripPolygon(EAST, 3);
    expect(polygon.length).toBeGreaterThanOrEqual(4);
    expect(pointInPolygon([30.07, 50.01], polygon)).toBe(true);
    expect(pointInPolygon([30.07, 50.04], polygon)).toBe(false);
    expect(pointInPolygon([30.2, 50.0], polygon)).toBe(false);
    const bent = arrow('b', [[30.0, 50.0], [30.0, 50.045], [30.07, 50.045]]);
    const bentPolygon = stripPolygon(bent, 3);
    expect(pointInPolygon([30.0, 50.02], bentPolygon)).toBe(true);
    expect(pointInPolygon([30.035, 50.045], bentPolygon)).toBe(true);
    expect(pointInPolygon([30.05, 50.0], bentPolygon)).toBe(false);
  });
});

describe('рубеж задачи дня', () => {
  // ~20 км на восток; 0,1° долготы ≈ 7,1 км.
  const LONG = arrow('long', [[30.02, 50.0], [30.3, 50.0]]);
  const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
  const meridian = (km: number): LonLat[] => [[30.02 + km / KM_LON, 49.95], [30.02 + km / KM_LON, 50.05]];

  it('берёт линию задачи своей стороны, которую пересекает стрелка', () => {
    const state = withLines(fixtureOperation(), {
      'obj-red': [[30.12, 49.95], [30.12, 50.05]],
      'obj-blue': [[30.1, 49.95], [30.1, 50.05]],
    });
    const result = dayTaskLine(state, 'red', LONG);
    expect(result.objectiveId).toBe('obj-red');
    expect(result.line).toEqual([[30.12, 49.95], [30.12, 50.05]]);
  });

  it('несколько пересечений — ближайшая к началу по ходу стрелки', () => {
    const base = fixtureOperation();
    const state = withLines({
      ...base,
      scenario: {
        ...base.scenario,
        objectives: [
          ...base.scenario.objectives,
          { ...base.scenario.objectives[0]!, id: 'obj-red-2', title: 'Второй рубеж', lineMarkerId: 'm-2' },
        ],
      },
    }, {
      'obj-red': [[30.22, 49.95], [30.22, 50.05]],
      'obj-red-2': [[30.1, 49.95], [30.1, 50.05]],
    });
    expect(dayTaskLine(state, 'red', LONG).objectiveId).toBe('obj-red-2');
    expect(dayTaskLine(state, 'red', arrow('rev', [...LONG.points].reverse())).objectiveId).toBe('obj-red');
  });

  it('своя оборонительная линия в 0 км и пересечения ближе 5 км не берутся; задача «овладеть» в 12 км — берётся', () => {
    const base = fixtureOperation();
    const objective = base.scenario.objectives[0]!;
    const withObjectives = (rows: readonly (readonly [string, string])[]): OperationState => ({
      ...base,
      scenario: { ...base.scenario, objectives: rows.map(([id, title]) => ({ ...objective, id, title, lineMarkerId: `m-${id}` })) },
    });
    const state = withLines(withObjectives([
      ['obj-hold', 'Удерживать рубеж обороны'], ['obj-near', 'Овладеть опушкой'],
      ['obj-defend', 'Прочно оборонять занимаемый рубеж'], ['obj-take', 'Овладеть рубежом'],
    ]), {
      'obj-hold': meridian(0), 'obj-near': meridian(3), 'obj-defend': meridian(8), 'obj-take': meridian(12),
    });
    const result = dayTaskLine(state, 'red', LONG);
    expect(PLANNING.arrow.minLineDistanceKm).toBe(5);
    expect(result.objectiveId).toBe('obj-take');
    expect(firstCrossKm(LONG, result.line, PLANNING.arrow.minLineDistanceKm)).toBeCloseTo(12, 1);

    // Только своя оборона и близкая линия — рубеж у конца стрелки.
    const holdOnly = withLines(withObjectives([['obj-hold', 'УДЕРЖАНИЕ рубежа'], ['obj-near', 'Овладеть опушкой']]), {
      'obj-hold': meridian(10), 'obj-near': meridian(3),
    });
    const fallback = dayTaskLine(holdOnly, 'red', LONG);
    expect(fallback.objectiveId).toBeNull();
    expect(firstCrossKm(LONG, fallback.line) ?? arrowLengthKm(LONG)).toBeCloseTo(arrowLengthKm(LONG), 1);
  });

  it('задача удержания — «удерж», «оборонять», «организовать оборону»; «прорвать оборону» — рубеж наступления', () => {
    const base = fixtureOperation();
    const objective = base.scenario.objectives[0]!;
    const withObjectives = (rows: readonly (readonly [string, string])[]): OperationState => ({
      ...base,
      scenario: { ...base.scenario, objectives: rows.map(([id, title]) => ({ ...objective, id, title, lineMarkerId: `m-${id}` })) },
    });
    const state = withLines(withObjectives([
      ['obj-org', 'Организовать оборону на рубеже'], ['obj-defend', 'Оборонять мост'], ['obj-break', 'Прорвать оборону противника'],
    ]), { 'obj-org': meridian(6), 'obj-defend': meridian(7), 'obj-break': meridian(9) });
    expect(dayTaskLine(state, 'red', LONG).objectiveId).toBe('obj-break');
  });

  it('не пересекает ни одна линия — отрезок 6 км поперёк последнего звена через конец', () => {
    const state = withLines(fixtureOperation(), { 'obj-red': [[30.4, 49.9], [30.4, 50.1]] });
    const result = dayTaskLine(state, 'red', EAST);
    expect(result.objectiveId).toBeNull();
    expect(result.line).toHaveLength(2);
    expect(distanceKm(result.line[0]!, result.line[1]!)).toBeCloseTo(6, 1);
    expect(distanceKm(result.line[0]!, EAST.points[1]!)).toBeCloseTo(3, 1);
    expect(result.line[0]![0]).toBeCloseTo(30.12, 3);
    expect(result.line[1]![0]).toBeCloseTo(30.12, 3);
  });

  it('линий нет вовсе — тот же запасной отрезок, без падения', () => {
    const result = dayTaskLine(fixtureOperation(), 'red', EAST);
    expect(result.objectiveId).toBeNull();
    expect(distanceKm(result.line[0]!, result.line[1]!)).toBeCloseTo(6, 1);
    expect(dayTaskLine(fixtureOperation(), 'red', arrow('e', []))).toEqual({ line: [], objectiveId: null });
  });
});

describe('проверка вариантов стрелки', () => {
  const state = fixtureOperation();
  const good = (id: string, dLat = 0) => arrow(id, [[30.02, 50.0 + dLat], [30.12, 50.0 + dLat]]);

  it('хорошая стрелка — без замечаний', () => {
    expect(validateArrows(state, 'red', [good('a')])).toEqual([]);
  });

  it('TOO_SHORT', () => {
    const issues = validateArrows(state, 'red', [good('a'), arrow('b', [[30.02, 50.0], [30.04, 50.0]])]);
    expect(issues).toEqual([{ arrowId: 'b', code: 'TOO_SHORT', message: 'Вариант 2: стрелка короче 3 км' }]);
  });

  it('ONE_POINT', () => {
    const issues = validateArrows(state, 'red', [arrow('a', [[30.02, 50.0]])]);
    expect(issues.map(issue => issue.code)).toEqual(['ONE_POINT']);
    expect(issues[0]!.message).toBe('Вариант 1: у стрелки одна точка — нужны начало и конец');
  });

  it('OUTSIDE_SHEET', () => {
    const issues = validateArrows(state, 'red', [arrow('a', [[30.02, 50.0], [30.6, 50.0]])]);
    expect(issues.map(issue => issue.code)).toContain('OUTSIDE_SHEET');
    expect(issues.find(issue => issue.code === 'OUTSIDE_SHEET')!.message).toBe('Вариант 1: стрелка выходит за пределы листа карты');
  });

  it('OUTSIDE_SHEET не проверяется, если у карты нет границ', () => {
    const noMap = { ...state, initialMap: null };
    expect(validateArrows(noMap, 'red', [arrow('a', [[30.02, 50.0], [30.6, 50.0]])]).map(issue => issue.code)).not.toContain('OUTSIDE_SHEET');
  });

  it('FAR_FROM_OWN: считаются только свои части с силой, любого рода войск', () => {
    const far = arrow('c', [[30.2, 50.0], [30.3, 50.0]]);
    const issues = validateArrows(state, 'red', [good('a'), good('b', 0.03), far]);
    expect(issues).toEqual([{ arrowId: 'c', code: 'FAR_FROM_OWN', message: 'Вариант 3: начало стрелки дальше 10 км от своих войск' }]);

    let emptied = state;
    for (const unit of Object.values(state.units)) {
      if (unit.sideId === 'red') emptied = withUnit(emptied, unit.id, { personnel: { strength: 0 } });
    }
    expect(validateArrows(emptied, 'red', [good('a')]).map(issue => issue.code)).toEqual(['FAR_FROM_OWN']);

    const guns = withUnit(emptied, 'r-log', { personnel: { strength: 100 }, service: 'ARTILLERY' });
    // Рядом только артиллерия: до начала своих войск близко, но ударную группировку взять не из чего.
    expect(validateArrows(guns, 'red', [good('a')])).toEqual([
      { arrowId: 'a', code: 'NO_STRIKE_GROUP', message: 'Вариант 1: нет свободных сухопутных частей на связи — ударную группировку взять не из чего' },
    ]);
    // Сухопутные части без связи в группировку не идут.
    let lost = state;
    for (const unit of Object.values(state.units)) {
      if (unit.sideId === 'red' && unit.service === 'GROUND') lost = withUnit(lost, unit.id, { comms: 'LOST' });
    }
    expect(validateArrows(lost, 'red', [good('a')]).map(issue => issue.code)).toEqual(['NO_STRIKE_GROUP']);
  });

  it('DUPLICATE: концы и середины ближе 2 км', () => {
    const twin = arrow('b', [[30.02, 50.005], [30.12, 50.005]]);
    const issues = validateArrows(state, 'red', [good('a'), twin]);
    expect(issues).toEqual([{ arrowId: 'a', code: 'DUPLICATE', message: 'Вариант 1 почти совпадает с вариантом 2' }]);
  });

  it('не DUPLICATE: концы рядом, а середины разошлись', () => {
    const bowed = arrow('b', [[30.02, 50.0], [30.07, 50.04], [30.12, 50.0]]);
    expect(validateArrows(state, 'red', [good('a'), bowed])).toEqual([]);
  });

  it('TOO_MANY: больше 4 вариантов', () => {
    const five = [0, 0.02, 0.04, 0.06, 0.08].map((d, i) => arrow(`v${i}`, [offsetKm([30.02, 50.0 + d], 0, 0), offsetKm([30.12, 50.0 + d], 0, 0)]));
    const issues = validateArrows(state, 'red', five);
    expect(issues.filter(issue => issue.code === 'TOO_MANY')).toEqual([{ arrowId: 'v4', code: 'TOO_MANY', message: 'Не больше 4 вариантов' }]);
  });
});
