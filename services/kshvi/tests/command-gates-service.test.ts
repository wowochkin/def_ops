import { describe, expect, it } from 'vitest';
import { ConductCommandService } from '../src/instances/conduct-command-service';

const narrow = { allowedSeverities: [1], allowedAreas: ['a'], allowedStages: ['s'], allowEffects: true };
const actor = { userId: 'leader', role: 'LEADER', organizationId: 'org', sideId: 'blue' };

describe('ConductCommandService в режиме проведения', () => {
  it('адаптивная вводная вне делегирования применяется в cmd-session и ждёт утверждения в old-session', async () => {
    const service = new ConductCommandService({
      operations: { knownInstanceIds: [], availableChannelIds: [], channels: [], nodes: [], delegation: narrow },
      commandModeOf: async id => id === 'cmd-session',
    });
    const input = {
      id: 'adaptive-1',
      kind: 'ADAPTIVE' as const,
      severity: 9,
      areaId: 'a',
      stageId: 's',
      effects: [],
      recipients: ['n'],
      channelId: 'c',
      actualAt: '2030-01-01T01:00:00Z',
    };
    const command = { type: 'input.adaptive' as const, commandId: 'cmd-1', at: '2030-01-01T01:00:00Z', input };

    const applied = await service.execute({ sessionId: 'cmd-session', branchId: 'main', expectedRevision: 0, actor }, command);
    expect(applied.state.inputs['adaptive-1']).toMatchObject({ status: 'APPLIED', bypassedGate: 'APPROVAL_REQUIRED' });
    expect(Object.keys(applied.state.approvalRequests)).toHaveLength(0);

    const pending = await service.execute({ sessionId: 'old-session', branchId: 'main', expectedRevision: 0, actor }, { ...command, commandId: 'cmd-2', input: { ...input, id: 'adaptive-2' } });
    expect(pending.state.inputs['adaptive-2']).toMatchObject({ status: 'APPROVAL_REQUIRED' });
    expect(Object.keys(pending.state.approvalRequests).length).toBeGreaterThan(0);
  });
});