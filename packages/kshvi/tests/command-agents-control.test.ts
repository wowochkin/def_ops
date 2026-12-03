import { describe, expect, it } from 'vitest';
import { agentSides, applyDecisionCommand, permissiveBounds, projectSide, projectTruth, resolveDecisionActor } from '../src/command';
import { agentOperation } from './helpers/command-agents-fixture';

describe('стороны под управлением агентов', () => {
  it('против компьютера: агент ведёт обе стороны, игрок blue командует поверх него', () => {
    const state = agentOperation();
    expect(state.sideControl).toEqual({ blue: 'HUMAN', red: 'AGENT' });
    expect(agentSides(state)).toEqual(['blue', 'red']);
    expect(state.agents!.blue).toMatchObject({ sideId: 'blue', cycleIndex: 0 });
    expect(state.areaBounds.blue).toHaveLength(8);
    expect(state.agents!.red).toMatchObject({ boldness: 'BOLD', cycleIndex: 0, pressure: 0, nextCycleAt: state.clock.startAt });
    expect(state.areaBounds.red).toHaveLength(8);
    expect(state.areaBounds.red![0]).toEqual(permissiveBounds('red', state.areaBounds.red![0]!.area));
  });
  it('две команды: все стороны — люди, агентов нет, памяти агентов нет', () => {
    const state = agentOperation({ mode: 'TEAM_VS_TEAM' });
    expect(Object.values(state.sideControl!)).toEqual(['HUMAN', 'HUMAN']);
    expect(agentSides(state)).toEqual([]);
    expect(state.agents).toEqual({});
  });
  it('проекция любой стороны не содержит памяти агентов, их замысла и класса истины', () => {
    const state = agentOperation();
    for (const side of ['red', 'blue']) {
      const json = JSON.stringify(projectSide(state, side));
      expect(json).not.toMatch(/"agents"|agent\.intent|sideControl|isFalse|pressure/);
    }
    expect(projectTruth(state).agents!.red).toBeDefined();
  });
  it('агент может задать границы; resolveDecisionActor разрешает только setBounds', () => {
    const state = agentOperation();
    const bounds = permissiveBounds('red', 'FIRES');
    const actor = { userId: 'agent:red', role: 'AGENT' as const, sideId: 'red', area: null };
    expect(resolveDecisionActor(state, { type: 'setBounds', bounds }, { userId: 'agent:red', role: 'AGENT', sideId: 'red' })).toMatchObject({ role: 'AGENT' });
    expect(() => resolveDecisionActor(state, { type: 'accept', decisionId: 'x' }, { userId: 'agent:red', role: 'AGENT', sideId: 'red' })).toThrow('403: Роль не участвует');
    const next = applyDecisionCommand(state, { type: 'setBounds', bounds }, actor);
    expect(next.areaBounds.red!.find(row => row.area === 'FIRES')).toEqual(bounds);
  });
});