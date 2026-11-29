import { describe, expect, it } from 'vitest';
import { distanceKm, upsertContact } from '../src/command';
import type { Contact } from '../src/command';
import { AT, fixtureOperation, runSystem, stubRng, withUnit } from './helpers/command-operation-fixture';

const near = (km: number) => withUnit(fixtureOperation(), 'b-brig-1', { position: [30.02 + km / 71.45, 50] });
const seen = (state: ReturnType<typeof fixtureOperation>, rng = stubRng()) => runSystem(state, 'knowledge', 60, rng).state.knowledge.red!.find(c => c.unitId === 'b-brig-1');
const old = (patch: Partial<Contact> = {}): Contact => ({ id: 'red:b-brig-1', observerSideId: 'red', unitId: 'b-brig-1', position: [30.28, 50], observedAt: AT, confidence: 0.8, source: 'RECON', isFalse: false, ...patch });

describe('система осведомлённости', () => {
  it('в радиусе — верное сведение рядом с истиной с достоверностью между краем и близью', () => {
    const contact = seen(near(8))!;
    expect(contact).toMatchObject({ id: 'red:b-brig-1', observerSideId: 'red', source: 'RECON', isFalse: false });
    expect(contact.observedAt).toBe(fixtureOperation().clock.now);
    expect(distanceKm(contact.position, [30.02 + 8 / 71.45, 50])).toBeLessThan(3);
    expect(contact.confidence).toBeGreaterThan(0.5);
    expect(contact.confidence).toBeLessThan(0.9);
  });
  it('вне радиуса сведений нет', () => { expect(seen(near(12))).toBeUndefined(); });
  it('ложное донесение: смещено на 15 км, источник REPORT; верное обнаружение его заменяет', () => {
    const state = runSystem(near(8), 'knowledge', 60, stubRng({ 'contact:red:b-brig-1': 0.01 })).state;
    const fake = state.knowledge.red!.find(c => c.unitId === 'b-brig-1')!;
    expect(fake).toMatchObject({ isFalse: true, source: 'REPORT' });
    expect(distanceKm(fake.position, [30.02 + 8 / 71.45, 50])).toBeCloseTo(15, 0);
    const fixed = runSystem(state, 'knowledge', 60, stubRng()).state.knowledge.red!.filter(c => c.unitId === 'b-brig-1');
    expect(fixed).toHaveLength(1);
    expect(fixed[0]!.isFalse).toBe(false);
  });
  it('беспилотник даёт источник DRONE и видит дальше', () => {
    const state = withUnit(near(30), 'r-brig-1', { service: 'DRONES' });
    expect(seen(state)).toMatchObject({ source: 'DRONE' });
  });
  it('туман снижает вероятность: при dt = 30 мин вероятность 0,5, бросок 0,6 не обнаруживает', () => {
    const fog = { ...near(8), weather: { at: AT, temperatureC: null, windMps: null, precipitationMmH: null, visibilityKm: 0.5, soilMoisture: null } };
    expect(runSystem(fog, 'knowledge', 30, stubRng({ 'detect:red:b-brig-1': 0.6 })).state.knowledge.red).toEqual([]);
    expect(runSystem(near(8), 'knowledge', 30, stubRng({ 'detect:red:b-brig-1': 0.6 })).state.knowledge.red).toHaveLength(1);
  });
  it('в соприкосновении обнаружение обязательно и без броска', () => {
    const rng = stubRng({ 'detect:red:b-brig-1': 0.999 });
    const state = withUnit(fixtureOperation(), 'b-brig-1', { position: [30.05, 50] });
    expect(runSystem(state, 'knowledge', 5, rng).state.knowledge.red).toHaveLength(1);
    expect(rng.calls.filter(call => call.startsWith('detect:'))).toEqual([]);
  });
  it('необновлённое сведение вдвое теряет достоверность за 6 часов и исчезает ниже 0,1', () => {
    const state = upsertContact(fixtureOperation(), old());
    const half = runSystem(state, 'knowledge', 360).state.knowledge.red![0]!;
    expect(half.confidence).toBeCloseTo(0.4, 6);
    expect(half.observedAt).toBe(AT);
    expect(runSystem(upsertContact(fixtureOperation(), old({ confidence: 0.15 })), 'knowledge', 360).state.knowledge.red).toEqual([]);
  });
  it('уничтоженная единица не наблюдается, upsertContact заменяет по id', () => {
    const dead = withUnit(near(8), 'b-brig-1', { personnel: { strength: 0, authorized: 4000, killed: 3000, wounded: 1000 } });
    expect(seen(dead)).toBeUndefined();
    expect(upsertContact(upsertContact(fixtureOperation(), old()), old({ confidence: 0.3 })).knowledge.red).toHaveLength(1);
  });
  it('класс контакта: тыл — SUPPLY, связь — COMMAND_POST, пехота — COMBAT', () => {
    const logistics = seen(withUnit(near(8), 'b-brig-1', { service: 'LOGISTICS' }))!;
    expect(logistics.observedClass).toBe('SUPPLY');
    const signals = seen(withUnit(near(8), 'b-brig-1', { service: 'SIGNALS' }))!;
    expect(signals.observedClass).toBe('COMMAND_POST');
    expect(seen(near(8))!.observedClass).toBe('COMBAT');
  });
});