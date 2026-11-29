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
  agentOperation({ units: [moraleTestUnit({ id: 'r1', sideId: 'red', morale: null, stocks: { fuelKm: null, ammoSalvos: 5 } })] }),
  'red',
  );
  const input = buildEngineProjection(view, { agentId: 'agent-red', cycleIndex: 1, revision: 0 });
  expect(input.ownForces[0]!.mps).toEqual({ confidence: null, stress: null });
  expect(input.resources.supplyFraction).toBeNull();
});
it('вход не содержит ничего вне проекции: нет чужих идентификаторов и истины', () => {
  const state = agentOperation();
  const json = JSON.stringify(buildEngineProjection(projectSide(state, 'red'), { agentId: 'agent-red', cycleIndex: 1, revision: 0 }));
  for (const unit of Object.values(state.units).filter(u => u.sideId === 'blue')) expect(json).not.toContain(unit.id);
});