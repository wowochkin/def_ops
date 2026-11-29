import { beforeAll, describe, expect, it } from 'vitest';
import { neighborDirections, reconcileSections, requiredEscalation } from '../src/command';
import { AT, decisionOperation, draftOf } from './helpers/command-decisions-fixture';

const broken = (state: ReturnType<typeof decisionOperation>, ids: string[]) => reconcileSections({
  ...state,
  journal: [
    ...state.journal,
    {
      seq: state.journal.length + 1,
      at: AT,
      type: 'checkpoint',
      sideId: null,
      payload: { index: 1, at: AT, newReports: 0, contradictions: 0, brokenObjectiveIds: ids },
    },
  ],
});

describe('цепочка поломок', () => {
  beforeAll(() => {
    decisionOperation();
  }, 30_000);

  it('соседи — по порядку направлений стороны', () => {
    const state = decisionOperation();
    expect(neighborDirections(state, 'red', 'dir-n')).toEqual(['dir-s']);
    expect(neighborDirections(state, 'blue', 'dir-b')).toEqual([]);
  });
  it('сорванная задача открывает стык соседа: секция JUNCTION у командующего, действующее решение сорвано', () => {
    const state = broken(decisionOperation(), ['obj-n']);
    const junction = state.sections.red!.find(item => item.kind === 'JUNCTION')!;
    expect(junction).toMatchObject({ area: 'DIRECTIONS', directionId: 'dir-s', decider: 'COMMANDER', status: 'OPEN' });
    expect(junction.title).toContain('фланг открыт');
    expect(junction.situation).toContainEqual({ label: 'Сорвана задача', value: expect.any(String), unit: null });
    expect(state.decisions['dec:red:standing:dir-n']!.status).toBe('FAILED');
    expect(state.journal).toContainEqual(expect.objectContaining({
      type: 'decision.failed',
      payload: expect.objectContaining({ cause: 'OBJECTIVE_FAILED', objectiveId: 'obj-n' }),
    }));
  });
  it('сосед срочнее и помечен угрозой стыку; секция одна на пару', () => {
    const quiet = decisionOperation();
    const state = broken(broken(quiet, ['obj-n']), ['obj-n']);
    expect(state.sections.red!.filter(item => item.kind === 'JUNCTION')).toHaveLength(1);
    const before = quiet.sections.red!.find(item => item.id === 'sec:red:dir:dir-s')!.urgency;
    const after = state.sections.red!.find(item => item.id === 'sec:red:dir:dir-s')!;
    expect(after.urgency).toBeCloseTo(Math.min(1, before + 0.3), 5);
    expect(after.situation).toContainEqual({ label: 'Угроза стыку', value: 1, unit: 'ед.' });
  });
  it('решение в секции соседа теперь требует командующего (JUNCTION_THREAT)', () => {
    const state = broken(decisionOperation(), ['obj-n']);
    const decision = draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-s', actionTypeId: 'cover-flank', unitIds: ['r-s1'] });
    expect(requiredEscalation(state, decision)).toContain('JUNCTION_THREAT');
  });
  it('чужая сторона цепочки не затронута', () => {
    expect(broken(decisionOperation(), ['obj-n']).sections.blue!.some(item => item.kind === 'JUNCTION')).toBe(false);
  });
});