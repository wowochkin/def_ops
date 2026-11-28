import { describe, expect, it } from 'vitest';
import { emptyConductState, executeConductCommand, type ConductActor, type ConductOperations } from '../src/commands/conduct';
import { applyDelegation, proposeInput } from '../src/runtime/input';

const adaptive = { id: 'i1', kind: 'ADAPTIVE' as const, severity: 3, areaId: 'a', stageId: 's', effects: [] };
const narrow = { allowedSeverities: [1], allowedAreas: ['a'], allowedStages: ['s'], allowEffects: true };
const early = { kind: 'PLANNED' as const, sourceRole: 'leader', recipients: ['n'], scheduledAt: '2030-01-02T00:00:00Z', actualAt: '2030-01-01T00:00:00Z', channelId: 'c' };

const actor: ConductActor = { userId: 'leader', role: 'LEADER', organizationId: 'org', sideId: 'blue' };
const operations: ConductOperations = {
  knownInstanceIds: ['node-1'],
  availableChannelIds: ['radio'],
  channels: [],
  nodes: [],
  delegation: narrow,
};

describe('шлюзы вводных в проведении', () => {
  it('без режима проведения шлюзы прежние', () => {
    expect(applyDelegation(narrow, adaptive).status).toBe('APPROVAL_REQUIRED');
    expect(proposeInput(early).approval.status).toBe('REVIEW_REQUIRED');
  });
  it('вводная вне делегирования применяется, заявки нет, обход записан', () => {
    const result = applyDelegation(narrow, adaptive, { commandMode: true });
    expect(result).toMatchObject({ status: 'APPLIED', bypassedGate: 'APPROVAL_REQUIRED' });
    expect('request' in result).toBe(false);
  });
  it('досрочная плановая вводная не ждёт проверки', () => {
    const proposed = proposeInput(early, { commandMode: true });
    expect(proposed.deviation).toBe('EARLY');
    expect(proposed.approval.status).toBe('PLANNED');
    expect(proposed).toMatchObject({ bypassedGate: 'REVIEW_REQUIRED' });
  });
});

describe('executeConductCommand в режиме проведения', () => {
  it('адаптивная вводная вне делегирования применяется без заявки', async () => {
    const state = emptyConductState('scenario-1');
    const result = await executeConductCommand(state, {
      type: 'input.adaptive',
      commandId: 'adaptive-1',
      at: '2030-01-01T01:00:00Z',
      input: { ...adaptive, recipients: ['n'], channelId: 'c', actualAt: '2030-01-01T01:00:00Z' },
    }, actor, operations, { commandMode: true });
    expect(result.state.inputs.i1).toMatchObject({ status: 'APPLIED', bypassedGate: 'APPROVAL_REQUIRED' });
    expect(Object.keys(result.state.approvalRequests)).toHaveLength(0);
  });

  it('input.approve и time.pause отклоняются в проведении', async () => {
    const state = emptyConductState('scenario-1');
    await expect(executeConductCommand(state, {
      type: 'input.approve',
      commandId: 'approve-1',
      at: '2030-01-01T01:00:00Z',
      requestId: 'request-i1',
      approved: true,
    }, actor, operations, { commandMode: true })).rejects.toThrow('В проведении вводные не утверждаются: шлюз не останавливает поток');
    await expect(executeConductCommand(state, {
      type: 'time.pause',
      commandId: 'pause-1',
      at: '2030-01-01T01:00:00Z',
    }, actor, operations, { commandMode: true })).rejects.toThrow('В проведении время идёт само: пауза, темп и скачок недоступны');
  });

  it('без режима проведения input.approve и time.pause работают как раньше', async () => {
    let state = emptyConductState('scenario-2');
    const adaptiveResult = await executeConductCommand(state, {
      type: 'input.adaptive',
      commandId: 'adaptive-outside',
      at: '2030-01-01T01:00:00Z',
      input: { ...adaptive, id: 'adaptive-out', recipients: ['n'], channelId: 'c', actualAt: '2030-01-01T01:00:00Z' },
    }, actor, operations);
    state = adaptiveResult.state;
    const requestId = adaptiveResult.state.inputs['adaptive-out']!.requestId!;
    const approved = await executeConductCommand(state, {
      type: 'input.approve',
      commandId: 'approve-2',
      at: '2030-01-01T01:01:00Z',
      requestId,
      approved: true,
    }, actor, operations);
    expect(approved.state.inputs['adaptive-out']!.status).toBe('APPLIED');

    const paused = await executeConductCommand(approved.state, {
      type: 'time.pause',
      commandId: 'pause-2',
      at: '2030-01-01T01:02:00Z',
    }, actor, operations);
    expect((paused.state.world.state.Time as { status?: string }).status).toBe('PAUSED');
  });
});