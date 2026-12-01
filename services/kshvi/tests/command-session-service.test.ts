import { describe, expect, it } from 'vitest';
import { CommandSessionService, afterSessionCreated, type CommandActor, type CommandDraftSource } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const source = (commandMode: 'TEAM_VS_COMPUTER' | null = 'TEAM_VS_COMPUTER'): CommandDraftSource => ({ load: async () => ({ commandMode, draft: fixtureDraft() }) });
const actor = (patch: Partial<CommandActor> = {}): CommandActor => ({ userId: 'u', organizationId: 'org', activeRole: 'COMMANDER', sideId: 'red', authorities: ['projection:read'], ...patch });
const make = (options: { commandMode?: 'TEAM_VS_COMPUTER' | null; operations?: InMemoryCommandOperationStore; weather?: any } = {}) =>
  new CommandSessionService({ source: source(options.commandMode === undefined ? 'TEAM_VS_COMPUTER' : options.commandMode), operations: options.operations ?? new InMemoryCommandOperationStore(), weather: options.weather });
const at = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();

describe('сервис сеанса проведения', () => {
  it('создаёт операцию один раз и возвращает её же при повторе', async () => {
    const operations = new InMemoryCommandOperationStore();
    const service = make({ operations });
    const first = await service.ensureOperation('org', 'ex', SESSION);
    expect(await service.ensureOperation('org', 'ex', SESSION)).toEqual(first);
    expect(await operations.load('org', SESSION)).toEqual(first);
  });
  it('сеанс без режима проведения и неготовый первый кадр отклоняются русской причиной', async () => {
    await expect(make({ commandMode: null }).ensureOperation('org', 'ex', SESSION)).rejects.toMatchObject({ status: 409, code: 'not_command_session' });
    const draft = fixtureDraft();
    const bad = { ...draft, forces: draft.forces.map(f => f.id === 'r-div-1' ? { ...f, position: { ...f.position, geometry: { status: 'UNKNOWN' as const, reason: 'нет' } } } : f) };
    const service = new CommandSessionService({ source: { load: async () => ({ commandMode: 'TEAM_VS_COMPUTER' as const, draft: bad }) }, operations: new InMemoryCommandOperationStore() });
    await expect(service.ensureOperation('org', 'ex', SESSION)).rejects.toMatchObject({ status: 422, code: 'first_frame_invalid' });
  });
  it('advance сохраняет ход, новый экземпляр сервиса продолжает с места остановки', async () => {
    const operations = new InMemoryCommandOperationStore();
    const first = await make({ operations }).advance('org', 'ex', SESSION, at(30));
    expect(first.clock.now).toBe(at(30));
    const second = await make({ operations }).advance('org', 'ex', SESSION, at(60));
    expect(second.clock.tick).toBe(12);
    expect(second.journal.slice(0, first.journal.length)).toEqual(first.journal);
  });
  it('погода берётся из источника по часам и попадает в состояние', async () => {
    const weather = async (_snapshot: string, hour: string) => ({ at: hour, temperatureC: 1, windMps: 2, precipitationMmH: 7, visibilityKm: 2, soilMoisture: 0.5 });
    const state = await make({ weather }).advance('org', 'ex', SESSION, at(10));
    expect(state.weather?.precipitationMmH).toBe(7);
  });
  it('проекция: своя сторона; чужая — 403; без стороны — только с TRUTH_READ; неизвестная сторона — 422', async () => {
    const service = make();
    expect((await service.projection(actor(), 'ex', SESSION, null)).sideId).toBe('red');
    expect((await service.projection(actor(), 'ex', SESSION, 'red')).sideId).toBe('red');
    await expect(service.projection(actor(), 'ex', SESSION, 'blue')).rejects.toMatchObject({ status: 403 });
    await expect(service.projection(actor({ sideId: null }), 'ex', SESSION, 'blue')).rejects.toMatchObject({ status: 403 });
    expect((await service.projection(actor({ sideId: null, authorities: ['projection:read', 'TRUTH_READ'] }), 'ex', SESSION, 'blue')).sideId).toBe('blue');
    await expect(service.projection(actor(), 'ex', SESSION, 'green')).rejects.toMatchObject({ status: 422, code: 'invalid_side' });
  });
  it('истина — только с TRUTH_READ', async () => {
    const service = make();
    await expect(service.truth(actor(), 'ex', SESSION)).rejects.toMatchObject({ status: 403 });
    expect((await service.truth(actor({ authorities: ['TRUTH_READ'] }), 'ex', SESSION)).sessionId).toBe(SESSION);
  });
  it('подписчик получает состояние после хода; отписка работает', async () => {
    const service = make();
    const ticks: number[] = [];
    const off = service.subscribe('org', SESSION, state => ticks.push(state.clock.tick));
    await service.advance('org', 'ex', SESSION, at(10));
    off();
    await service.advance('org', 'ex', SESSION, at(20));
    expect(ticks).toEqual([2]);
  });
  it('после создания сеанса операция двух команд строится сразу, против компьютера — с выбранной стороной', async () => {
    const operations = new InMemoryCommandOperationStore();
    const service = make({ operations });
    await afterSessionCreated(service, 'org', 'ex', { id: SESSION, commandMode: null });
    expect(await operations.load('org', SESSION)).toBeNull();
    await afterSessionCreated(service, 'org', 'ex', { id: SESSION, commandMode: 'TEAM_VS_COMPUTER' });
    expect(await operations.load('org', SESSION)).toBeNull();
    const created = await service.ensureOperation('org', 'ex', SESSION, 'blue');
    expect(created.sideControl?.blue).toBe('HUMAN');
    expect(created.sideControl?.red).toBe('AGENT');
    const again = await service.ensureOperation('org', 'ex', SESSION, 'red');
    expect(again.sideControl).toEqual(created.sideControl);
  });

  it('против компьютера первая проекция делает человеком запрошенную сторону и не переключает её', async () => {
    const service = make();
    const human = actor({ sideId: null });
    expect((await service.projection(human, 'ex', SESSION, 'blue')).sideId).toBe('blue');
    await expect(service.projection(human, 'ex', SESSION, 'red')).rejects.toMatchObject({ status: 403 });
    expect((await service.projection(human, 'ex', SESSION, 'blue')).sideId).toBe('blue');
  });

  it('две команды: участник без стороны закрепляется один раз и не переходит на другую', async () => {
    const operations = new InMemoryCommandOperationStore();
    const source = { load: async () => ({ commandMode: 'TEAM_VS_TEAM' as const, draft: fixtureDraft() }) };
    const first = new CommandSessionService({ source, operations });
    const blue = actor({ userId: 'p1', sideId: null });
    expect((await first.projection(blue, 'ex', SESSION, 'blue')).sideId).toBe('blue');
    await expect(first.projection(blue, 'ex', SESSION, 'red')).rejects.toMatchObject({ status: 403 });
    expect((await first.projection(blue, 'ex', SESSION, null)).sideId).toBe('blue');
    expect((await first.projection(actor({ userId: 'p2', sideId: null }), 'ex', SESSION, 'red')).sideId).toBe('red');
    await expect(first.projection(actor({ userId: 'p3', sideId: null }), 'ex', SESSION, null)).rejects.toMatchObject({ status: 403 });
    const reloaded = new CommandSessionService({ source, operations });
    await expect(reloaded.projection(blue, 'ex', SESSION, 'red')).rejects.toMatchObject({ status: 403 });
    expect((await reloaded.projection(blue, 'ex', SESSION, 'blue')).sideId).toBe('blue');
  });
});