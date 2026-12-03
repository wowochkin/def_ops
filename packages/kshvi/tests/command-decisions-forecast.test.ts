import { describe, expect, it } from 'vitest';
import { ensureTypicalVariants, evaluateDecision, forecastDecision, movementSpeedKmh, typicalVariantId } from '../src/command';
import { centroid, distanceKm } from '../src/command/decisions/geo';
import { DECISION_RULES } from '../src/command/decisions/rules';
import { decisionOperation, dUnit, draftOf } from './helpers/command-decisions-fixture';

const target = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;

describe('прогноз решения', () => {
  it('срок маршa: при speedKmh null берётся скорость марша, не дефолт 20 км/ч поля', { timeout: 60_000 }, () => {
    const unit = dUnit({ id: 'march', sideId: 'red', position: [30, 50], speedKmh: null });
    const state = decisionOperation([unit]);
    const forecast = forecastDecision(state, draftOf({ id: 'd-m', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['march'], geometry: target }), []);
    const speed = movementSpeedKmh(state, unit);
    const corners = target.coordinates.map(coord => distanceKm(unit.position, coord));
    const center = centroid(target.coordinates);
    const minDist = Math.min(...corners, center ? distanceKm(unit.position, center) : Infinity);
    const delivery = DECISION_RULES.delivery.connectedMinutes;
    expect(forecast.durationMinutes).toBe(Math.round((minDist / speed) * 60 + delivery));
  });
  it('часть, успевающая к цели, даёт вероятность выше, чем часть без связи', { timeout: 60_000 }, () => {
    const inside: [number, number] = [30, 50.2];
    const state = decisionOperation([dUnit({ id: 'ok', sideId: 'red', position: inside }), dUnit({ id: 'dead', sideId: 'red', position: inside, comms: 'LOST' })]);
    const make = (id: string) => draftOf({ id: `d-${id}`, sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: [id], geometry: target });
    const good = forecastDecision(state, make('ok'), []);
    const bad = forecastDecision(state, make('dead'), []);
    expect(good.successProbability).toBeGreaterThan(0.5);
    expect(bad.successProbability).toBe(0);
    expect(good.durationMinutes).toBeGreaterThan(0);
  });
  it('прогноз не меняет состояние и не пишет журнал', { timeout: 60_000 }, () => {
    const state = decisionOperation();
    const before = JSON.stringify(state);
    forecastDecision(state, draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['r-n1'], geometry: target }), []);
    expect(JSON.stringify(state)).toBe(before);
  });
  it('секции из столкновения попадают в задетые; сама секция — нет', { timeout: 60_000 }, () => {
    const state = decisionOperation();
    const other = draftOf({ id: 'o', sectionId: 'sec:red:area:FIRES', actionTypeId: 'artillery-fire-area', unitIds: ['r-n1'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } });
    const forecast = forecastDecision({ ...state, decisions: { ...state.decisions, o: other } }, draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['r-n1'], geometry: target }), ['o']);
    expect(forecast.affectedSectionIds).toContain('sec:red:area:FIRES');
    expect(forecast.affectedSectionIds).not.toContain('sec:red:dir:dir-n');
  });
  it('конвейер: столкновение, исполнимость и прогноз заполнены; границы читают прогноз', { timeout: 60_000 }, () => {
    const state = decisionOperation();
    const other = draftOf({ id: 'o', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'defend', unitIds: ['r-n1'], geometry: target });
    const result = evaluateDecision({ ...state, decisions: { ...state.decisions, o: other } }, draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['r-n1'], geometry: target }));
    expect(result.conflictsWith).toEqual(['o']);
    expect(result.conflictKinds).toEqual({ o: ['UNITS'] });
    expect(result.forecast).not.toBeNull();
  });
});

describe('типовые варианты', () => {
  it('у каждой открытой секции — три варианта своей области, собранные системой; прогноз дополняется по одному за шаг', { timeout: 35_000 }, () => {
    let state = ensureTypicalVariants(decisionOperation());
    const waiting = () => Object.values(state.decisions).filter(item => item.assembledBy.userId === 'system:typical' && item.forecast === null).length;
    const total = Object.values(state.decisions).filter(item => item.assembledBy.userId === 'system:typical').length;
    expect(waiting()).toBeGreaterThan(0);
    for (let i = 0; i < total && waiting() > 0; i += 1) state = ensureTypicalVariants(state);
    expect(waiting()).toBe(0);
    const fires = state.sections.red!.find(item => item.id === 'sec:red:area:FIRES')!;
    expect(fires.decisionIds).toEqual(expect.arrayContaining(['artillery-fire-area', 'counter-battery', 'missile-strike-node'].map(id => typicalVariantId(fires.id, id))));
    const variant = state.decisions[typicalVariantId(fires.id, 'missile-strike-node')]!;
    expect(variant).toMatchObject({ status: 'DRAFT', resourceAmount: 1, assembledBy: { userId: 'system:typical', area: 'FIRES' } });   // floor(10 × 0,1)
    expect(variant.forecast).not.toBeNull();
  });
  it('повторный вызов варианты не дублирует', { timeout: 35_000 }, () => {
    const once = ensureTypicalVariants(decisionOperation());
    expect(Object.keys(ensureTypicalVariants(once).decisions)).toEqual(Object.keys(once.decisions));
  });
});