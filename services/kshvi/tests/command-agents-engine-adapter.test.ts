import { expect, it } from 'vitest';
import { projectSide } from '@def-ops/kshvi/command';
import { agentOperation } from '../../../packages/kshvi/tests/helpers/command-agents-fixture';
import { testUnit as moraleTestUnit } from '../../../packages/kshvi/tests/helpers/command-morale-fixture';
import { buildEngineProjection, commandAgentProfile } from '../src/command/agents/engine-adapter';

it('три профиля дерзости проходят проверку и упорядочены по риску', () => {
  const [c, b, r] = (['CAUTIOUS', 'BOLD', 'RECKLESS'] as const).map(commandAgentProfile);
  expect(c!.risk).toBeLessThan(b!.risk);
  expect(b!.risk).toBeLessThan(r!.risk);
  expect(c!.maxAdvanceThreat).toBeLessThan(r!.maxAdvanceThreat);
  expect(c!.onInsufficientData).toBe('HOLD');
});
it('неизвестное МПС и запас остаются null во входе оценщика', () => {
  const view = projectSide(
  agentOperation({ units: [moraleTestUnit({ id: 'r1', sideId: 'red', morale: null, stocks: { fuelKm: null, ammoSalvos: 5 }, equipment: { tank: { ready: 3, damaged: 0, destroyed: 0 } } })] }),
  'red',
  );
  const input = buildEngineProjection(view, { agentId: 'agent-red', cycleIndex: 1, revision: 0 });
  expect(input.ownForces[0]!.mps).toEqual({ confidence: null, stress: null });
  expect(input.resources.supplyFraction).toBeNull();
});
it('техника во входе оценщика целая, части без техники не передаются', () => {
  const equipped = moraleTestUnit({ id: 'r1', sideId: 'red', morale: 80 });
  const bare = moraleTestUnit({ id: 'r2', sideId: 'red', morale: 80 });
  const state = agentOperation({
    units: [
      { ...equipped, equipment: { tank: { ready: 250.874, damaged: 10.2, destroyed: 0.4 } } } as typeof equipped,
      { ...bare, equipment: {} } as typeof bare,
    ],
  });
  const input = buildEngineProjection(projectSide(state, 'red'), { agentId: 'agent-red', cycleIndex: 1, revision: 0 });
  expect(input.ownForces.map(f => f.id)).toEqual(['r1']);
  expect(input.ownForces[0]!.operationalEquipment).toBe(251);
  expect(input.ownForces[0]!.totalEquipment).toBe(261);
  expect(JSON.stringify(input.ownForces)).not.toContain('null,');
  for (const f of input.ownForces) {
    expect(Number.isInteger(f.operationalEquipment)).toBe(true);
    expect(Number.isInteger(f.totalEquipment)).toBe(true);
  }
});
it('вход не содержит ничего вне проекции: нет чужих идентификаторов и истины', () => {
  const state = agentOperation();
  const json = JSON.stringify(buildEngineProjection(projectSide(state, 'red'), { agentId: 'agent-red', cycleIndex: 1, revision: 0 }));
  for (const unit of Object.values(state.units).filter(u => u.sideId === 'blue')) expect(json).not.toContain(unit.id);
});