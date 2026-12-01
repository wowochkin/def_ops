import { describe, expect, it } from 'vitest';
import { buildCommandDebrief, operationFrames, verifyJournalReplay } from '../src/command';
import { completedOperation } from './helpers/command-debrief-fixture';

const { initial, final } = completedOperation();
const checkpoints = final.journal.filter(fact => fact.type === 'checkpoint');

it('журнал воспроизводит итоговое состояние; потеря факта это выдаёт', { timeout: 600_000 }, () => {
  expect(verifyJournalReplay(initial, final)).toBe(true);
  expect(verifyJournalReplay(initial, { ...final, journal: final.journal.filter(fact => fact.type !== 'decision.accepted') })).toBe(false);
});

it('кадры: начало, по кадру на точку, конец — по возрастанию seq', { timeout: 600_000 }, () => {
  const frames = operationFrames(initial, final);
  expect(frames[0]).toMatchObject({ kind: 'START', index: null, seq: 0 });
  expect(frames.filter(frame => frame.kind === 'CHECKPOINT').map(frame => frame.seq)).toEqual(checkpoints.map(fact => fact.seq));
  expect(frames.at(-1)).toMatchObject({ kind: 'END', seq: final.journal.at(-1)!.seq });
  expect(frames.every((frame, i) => i === 0 || frame.seq >= frames[i - 1]!.seq)).toBe(true);
  expect(frames[1]!.state.clock.now).toBe(checkpoints[0]!.at);
});

describe('ход по контрольным точкам', () => {
  const debrief = buildCommandDebrief(final, initial);
  const side = debrief.sides[0]!;
  it('по записи на каждую точку и хвост; счётчики решений сходятся с журналом', { timeout: 600_000 }, () => {
    expect(side.timeline.filter(entry => entry.kind === 'CHECKPOINT')).toHaveLength(checkpoints.length);
    const total = (key: 'assembled' | 'accepted' | 'rejected' | 'delivered' | 'executed' | 'failed') =>
      side.timeline.reduce((sum, entry) => sum + entry[key], 0);
    const count = (type: string) => final.journal.filter(fact => fact.type === type && fact.sideId === side.sideId).length;
    expect([total('assembled'), total('accepted'), total('rejected'), total('delivered')])
      .toEqual([count('decision.assembled'), count('decision.accepted'), count('decision.rejected'), count('decision.delivered')]);
  });
  it('известных сил противника не больше, чем всего; без исходного состояния — null, не ноль', { timeout: 600_000 }, () => {
    for (const entry of side.timeline) expect(entry.enemyKnown!).toBeLessThanOrEqual(entry.enemyTotal!);
    expect(buildCommandDebrief(final).sides[0]!.timeline.every(entry => entry.enemyKnown === null && entry.enemyTotal === null)).toBe(true);
  });
  it('«осталось старому приказу»: в интервале по такой секции нет нового решения', { timeout: 600_000 }, () => {
    const sectionOf = (id: unknown) => final.decisions[String(id)]?.sectionId;
    let previous = 0;
    for (const entry of side.timeline) {
      const touched = final.journal.filter(fact => fact.seq > previous && fact.seq <= entry.seq && fact.sideId === side.sideId
        && (fact.type === 'decision.assembled' || fact.type === 'decision.accepted')).map(fact => sectionOf(fact.payload.decisionId));
      for (const kept of entry.carriedOver) expect(touched).not.toContain(kept.sectionId);
      previous = entry.seq;
    }
    expect(side.timeline.some(entry => entry.carriedOver.length > 0)).toBe(true);
  });
});