import { describe, expect, it } from 'vitest';
import { commsDeliveryDelayMinutes } from '../src/command';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const at = (km: number) => [30, 50 + km / 111.19] as const;
const comms = (state: ReturnType<typeof fixtureOperation>, id: string) => runSystem(state, 'comms').state.units[id]!.comms;

describe('система связи', () => {
  it('до 60 км — CONNECTED, до 120 — DEGRADED, дальше — LOST; верхняя единица на связи', () => {
    const near = withUnit(fixtureOperation(), 'r-brig-1', { position: at(0) });
    const div = (km: number) => withUnit(near, 'r-div-1', { position: at(km) });
    const place = (km: number) => withUnit(withUnit(fixtureOperation(), 'r-div-1', { position: [30, 50] }), 'r-brig-1', { position: at(km) });
    expect(comms(place(50), 'r-brig-1')).toBe('CONNECTED');
    expect(comms(place(70), 'r-brig-1')).toBe('DEGRADED');
    expect(comms(place(133), 'r-brig-1')).toBe('LOST');
    expect(comms(div(0), 'r-army')).toBe('CONNECTED');
  });
  it('связь восстанавливается при сближении (состояние пересчитывается заново)', () => {
    const far = withUnit(fixtureOperation(), 'r-brig-1', { comms: 'LOST' });
    expect(comms(far, 'r-brig-1')).toBe('CONNECTED');
  });
  it('подавление из commsJam ухудшает связь, но не улучшает', () => {
    const jammed = { ...fixtureOperation(), commsJam: { 'r-brig-1': 'LOST' as const, 'r-div-1': 'CONNECTED' as const } };
    expect(comms(jammed, 'r-brig-1')).toBe('LOST');
    expect(comms(jammed, 'r-div-1')).toBe('CONNECTED');
  });
  it('задержка доведения — сумма по цепочке; LOST в цепочке — не доводится', () => {
    const state = fixtureOperation();
    expect(commsDeliveryDelayMinutes(state, 'r-brig-1')).toBe(9);
    expect(commsDeliveryDelayMinutes(withUnit(state, 'r-div-1', { comms: 'DEGRADED' }), 'r-brig-1')).toBe(26);
    expect(commsDeliveryDelayMinutes(withUnit(state, 'r-div-1', { comms: 'LOST' }), 'r-brig-1')).toBeNull();
    expect(commsDeliveryDelayMinutes(state, 'нет-такой')).toBeNull();
  });
});