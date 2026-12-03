import { ACTION_TYPES } from '@def-ops/kshvi/command';
import { describe, expect, it } from 'vitest';
import { fixtureProjection, fixtureSection, fixtureUnit } from '../src/modern/kshvi/command/screens/decisions/fixtures';
import type { ScreenActor } from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import { suggestedDecisions } from '../src/modern/kshvi/command/screens/decisions/model/suggested';

const officerFires: ScreenActor = { userId: 'off-fires', role: 'STAFF_OFFICER', ownAreas: ['FIRES'] };

function projection() {
  return fixtureProjection({
    sections: [fixtureSection({ id: 'sec:fires', area: 'FIRES', title: 'Огонь', deadlineAt: '2030-01-01T06:12:00Z' })],
    decisions: [],
    ownUnits: [
      fixtureUnit({ id: 'm1', service: 'MISSILE', name: 'Ракета 1' }),
      fixtureUnit({ id: 'a1', service: 'ARTILLERY', name: 'Арт 1' }),
    ],
  });
}

let seq = 0;
const newDraftId = () => `d-${(seq += 1)}`;

describe('предлагаемые решения', () => {
  it('по открытому вопросу своей области предлагаются готовые варианты с силами и ресурсом', () => {
    const rows = suggestedDecisions({
      projection: projection(),
      actor: officerFires,
      actionTypes: ACTION_TYPES,
      newDraftId,
      poolFor: () => 40,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.variants.length).toBeGreaterThan(0);
    for (const variant of rows[0]!.variants) {
      expect(variant.state.unitIds.length > 0 || variant.unitsLabel === 'без назначения сил').toBe(true);
      if (variant.resourceLabel) expect(variant.state.resourceAmount).toBeGreaterThan(0);
      if (!variant.needsTarget && variant.targetLabel === null) expect(variant.state.geometry).toBeNull();
    }
  });

  it('силы подбираются по роду войск действия', () => {
    const rows = suggestedDecisions({
      projection: projection(),
      actor: officerFires,
      actionTypes: ACTION_TYPES,
      newDraftId,
      poolFor: () => 40,
    });
    const artillery = rows[0]!.variants.find(item => item.state.actionTypeId === 'artillery-fire-area');
    const missile = rows[0]!.variants.find(item => item.state.actionTypeId === 'missile-strike-node');
    expect(artillery?.state.unitIds).toEqual(['a1']);
    expect(missile?.state.unitIds).toEqual(['m1']);
  });

  it('чужие области не предлагаются', () => {
    const rows = suggestedDecisions({
      projection: projection(),
      actor: { userId: 'x', role: 'STAFF_OFFICER', ownAreas: ['LOGISTICS'] },
      actionTypes: ACTION_TYPES,
      newDraftId,
      poolFor: () => 40,
    });
    expect(rows).toHaveLength(0);
  });
});
