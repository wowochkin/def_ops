import { describe, expect, it } from 'vitest';
import { advanceOperation, type CommandUnit, type OperationState } from '@def-ops/kshvi/command';
import { CommandStreamHub } from '../src/command/command-stream-hub';
import { agentOperation } from '../../../packages/kshvi/tests/helpers/command-agents-fixture';
import { AT } from '../../../packages/kshvi/tests/helpers/command-morale-fixture';

function seenByRed(unit: CommandUnit, state: OperationState): boolean {
  if (unit.sideId === 'red') return true;
  return (state.knowledge.red ?? []).some(contact => contact.unitId === unit.id);
}

function plusMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

describe('CommandStreamHub', () => {
  const hub = new CommandStreamHub();
  const state = agentOperation({ mode: 'TEAM_VS_TEAM', seed: 'stream-hub' });
  const stepped = advanceOperation(state, plusMinutes(AT, 30), 30);

  it('Review Focus: кадры красных не содержат истины синих, замысла, памяти агентов и isFalse', () => {
    const red: string[] = [];
    const blue: string[] = [];
    hub.subscribe('s', 'red', (_e, d) => red.push(JSON.stringify(d)), state);
    hub.subscribe('s', 'blue', (_e, d) => blue.push(JSON.stringify(d)), state);
    hub.publish('s', stepped);
    for (const unit of Object.values(stepped.units).filter(u => u.sideId === 'blue' && !seenByRed(u, stepped))) {
      expect(red.join()).not.toContain(unit.id);
    }
    expect(red.join() + blue.join()).not.toMatch(/agent\.intent|"agents"|isFalse|sideControl/);
  });

  it('подписка сразу получает текущую проекцию своей стороны (возврат экрана без потери состояния)', () => {
    const frames: string[] = [];
    hub.subscribe('s', 'red', (_e, d) => frames.push(JSON.stringify(d)), stepped);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toContain('"sideId":"red"');
    expect(frames[0]).toContain(`"tick":${stepped.clock.tick}`);
  });

  it('падение писателя одной стороны не мешает другой и не бросает из publish', () => {
    const localHub = new CommandStreamHub();
    const reds: number[] = [];
    const blues: number[] = [];
    localHub.subscribe('s2', 'red', () => reds.push(1), state);
    localHub.subscribe('s2', 'blue', () => { throw new Error('writer down'); }, state);
    localHub.subscribe('s2', 'blue', () => blues.push(1), state);
    expect(() => localHub.publish('s2', stepped)).not.toThrow();
    expect(reds).toHaveLength(2);
    expect(blues).toHaveLength(2);
    expect(localHub.subscriberCount('s2', 'blue')).toBe(1);
  });

  it('подписчик, отписавшись, больше кадров не получает; subscriberCount честный', () => {
    const localHub = new CommandStreamHub();
    let count = 0;
    const off = localHub.subscribe('s3', 'red', () => { count += 1; }, state);
    expect(localHub.subscriberCount('s3', 'red')).toBe(1);
    localHub.publish('s3', stepped);
    off();
    expect(localHub.subscriberCount('s3', 'red')).toBe(0);
    localHub.publish('s3', stepped);
    expect(count).toBe(2);
  });
});