import { describe, expect, it } from 'vitest';
import { buildFirstFrame, firstFrameIssues, subtreeStrength } from '../src/command';
import { fixtureDraft, fixtureForce } from './helpers/command-operation-fixture';

describe('первый кадр из подготовки', () => {
  it('силы ARMY..REGIMENT становятся единицами, батальоны уходят в battalions', () => {
    const { units, issues } = buildFirstFrame(fixtureDraft());
    expect(issues).toEqual([]);
    expect(Object.keys(units).sort()).toEqual(['b-army', 'b-brig-1', 'b-div-1', 'b-log', 'r-army', 'r-brig-1', 'r-div-1', 'r-log']);
    expect(units['r-brig-1']).toMatchObject({ echelon: 'BRIGADE', parentId: 'r-div-1', service: 'GROUND', sideId: 'red', morale: null, comms: 'CONNECTED' });
    expect(units['r-brig-1']!.battalions).toEqual([{ id: 'r-bat-1', strengthShare: 0.375 }, { id: 'r-bat-2', strengthShare: 0.375 }]);
    expect(units['r-log']!.service).toBe('LOGISTICS');
  });
  it('численность единицы — остаток после подчинённых; сумма равна численности группировки', () => {
    const { units } = buildFirstFrame(fixtureDraft());
    expect(units['r-army']!.personnel).toMatchObject({ strength: 46000, authorized: 46000, killed: 0, wounded: 0 });
    expect(units['r-div-1']!.personnel.strength).toBe(8000);
    expect(units['r-brig-1']!.personnel.strength).toBe(4000);
    const red = Object.values(units).filter(unit => unit.sideId === 'red');
    expect(red.reduce((sum, unit) => sum + unit.personnel.strength, 0)).toBe(60000);
    expect(subtreeStrength(units, 'r-army')).toBe(60000);
  });
  it('техника свёрнутых батальонов складывается в единицу, неизвестное не считается', () => {
    const { units } = buildFirstFrame(fixtureDraft());
    expect(units['r-brig-1']!.equipment.tank).toEqual({ ready: 50, damaged: 4, destroyed: 0 });
  });
  it('запасы читаются из записей, отсутствие записи — null, ёмкость равна исходному запасу', () => {
    const { units, supplyCaps } = buildFirstFrame(fixtureDraft());
    expect(units['r-brig-1']!.stocks).toEqual({ fuelKm: 300, ammoSalvos: 10 });
    expect(units['r-army']!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
    expect(supplyCaps['r-log']).toEqual({ fuelKm: 500, ammoSalvos: 20 });
    expect(supplyCaps['r-army']).toEqual({ fuelKm: null, ammoSalvos: null });
  });
  it('направление берётся по рубежу задачи и наследуется подчинёнными', () => {
    const { units } = buildFirstFrame(fixtureDraft());
    expect(units['r-div-1']!.directionId).toBe('dir-n');
    expect(units['r-brig-1']!.directionId).toBe('dir-n');
    expect(units['r-army']!.directionId).toBeNull();
    expect(units['b-brig-1']!.directionId).toBe('dir-s');
  });
  it('маршрут и скорость читаются из позиции силы', () => {
    const draft = fixtureDraft({ forces: [fixtureForce({ id: 'r-1', sideId: 'red', level: 'BRIGADE', quantity: 1000, position: [30, 50], route: [[30, 50], [30, 50.5]], speedKmh: 12 })] });
    expect(buildFirstFrame(draft).units['r-1']).toMatchObject({ route: [[30, 50.5]], speedKmh: 12 });
  });
  it.each([
    ['нет позиции', { position: null }, 'У силы «Сила» нет известной позиции на исходной карте'],
    ['нет численности', { quantity: null }, 'У силы «Сила» не задана численность'],
    ['чужая сторона', { sideId: 'green' }, 'Сила «Сила» принадлежит стороне «green», которой нет в сценарии проведения'],
    ['неизвестный уровень', { level: 'FORMATION' }, 'У силы «Сила» неизвестный уровень «FORMATION»'],
    ['неизвестный род', { service: 'ТАНК' }, 'У силы «Сила» неизвестный род войск «ТАНК»'],
  ])('%s — причина названа, построение не падает', (_name, patch, text) => {
    const force = fixtureForce({ id: 'f', sideId: 'red', level: 'BRIGADE', quantity: 1000, position: [30, 50], name: 'Сила', ...patch } as never);
    expect(firstFrameIssues(fixtureDraft({ forces: [force] }))).toEqual([text]);
  });
  it('подчинённые крупнее старшей силы — причина, остаток 0', () => {
    const forces = [
      fixtureForce({ id: 'p', sideId: 'red', level: 'DIVISION', quantity: 1000, position: [30, 50], name: 'Дивизия' }),
      fixtureForce({ id: 'c', sideId: 'red', level: 'BRIGADE', parentId: 'p', quantity: 3000, position: [30, 50] }),
    ];
    const frame = buildFirstFrame(fixtureDraft({ forces }));
    expect(frame.issues).toEqual(['Численность подчинённых сил превышает численность силы «Дивизия»']);
    expect(frame.units.p!.personnel.strength).toBe(0);
  });
});