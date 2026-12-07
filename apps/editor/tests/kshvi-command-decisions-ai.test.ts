import { ACTION_TYPES } from '@def-ops/kshvi/command';
import { describe, expect, it } from 'vitest';
import { fixtureClock, fixtureProjection, fixtureSection, fixtureUnit } from '../src/modern/kshvi/command/screens/decisions/fixtures';
import {
  aiDecisionCatalog,
  aiDecisionMessages,
  parseAiDecisions,
} from '../src/modern/kshvi/command/screens/decisions/model/ai-decisions';
import { toAssembleCommand } from '../src/modern/kshvi/command/screens/decisions/model/constructor-state';
import type { ScreenActor } from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import { suggestedDecisions } from '../src/modern/kshvi/command/screens/decisions/model/suggested';

const officerFires: ScreenActor = { userId: 'off-fires', role: 'STAFF_OFFICER', ownAreas: ['FIRES'] };

function rows() {
  return suggestedDecisions({
    projection: fixtureProjection({
      sections: [fixtureSection({ id: 'sec:fires', area: 'FIRES', title: 'Огонь', deadlineAt: '2030-01-01T06:12:00Z' })],
      ownUnits: [
        fixtureUnit({ id: 'm1', service: 'MISSILE', name: 'Ракета 1' }),
        fixtureUnit({ id: 'a1', service: 'ARTILLERY', name: 'Арт 1' }),
      ],
      contacts: [{
        id: 'c1',
        observerSideId: 'blue',
        unitId: 'enemy-1',
        position: [30.4, 50.2],
        observedAt: '2030-01-01T05:48:00Z',
        confidence: 0.8,
        source: 'RECON',
        observedClass: 'COMBAT',
      }],
    }),
    actor: officerFires,
    actionTypes: ACTION_TYPES,
    newDraftId: () => 'draft-ai',
    poolFor: () => 40,
  });
}

describe('решения модели на экране', () => {
  it('в каталог попадают только готовые варианты, и выбор собирается в команду', () => {
    const catalog = aiDecisionCatalog(rows());
    const artillery = catalog.find(item => item.actionTypeId === 'artillery-fire-area');
    expect(artillery).toBeDefined();
    expect(artillery!.key).toBe('sec:fires::artillery-fire-area');
    expect(artillery!.state.unitIds).toEqual(['a1']);
    expect(artillery!.state.geometry?.kind).toBe('AREA');
    expect(artillery!.state.resourceAmount).toBeGreaterThan(0);
    expect(catalog.some(item => item.state.geometry === null && item.targetLabel === null)).toBe(false);

    const parsed = parseAiDecisions({
      decisions: [{ n: artillery!.n, reason: 'свежий контакт в полосе огня' }],
    }, catalog);
    expect(parsed.unreadable).toBe(false);
    expect(parsed.picks).toHaveLength(1);
    const command = toAssembleCommand(parsed.picks[0]!.state, {
      sideId: 'blue',
      actor: { userId: 'off-fires', role: 'STAFF_OFFICER' },
      clock: fixtureClock(),
    });
    expect(command).toMatchObject({
      type: 'assemble',
      draft: {
        sectionId: 'sec:fires',
        actionTypeId: 'artillery-fire-area',
        unitIds: ['a1'],
        sideId: 'blue',
      },
    });
    expect(command!.draft.geometry).toEqual(artillery!.state.geometry);
    expect(command!.draft.resourceAmount).toBe(artillery!.state.resourceAmount);
  });

  it('чужой ключ, повтор секции и выдуманное число не попадают в команду', () => {
    const catalog = aiDecisionCatalog(rows());
    const first = catalog[0]!;
    const parsed = parseAiDecisions(
      '```json\n' + JSON.stringify({
        decisions: [
          { key: first.key, reason: 'потери 45 человек' },
          { key: first.key, reason: 'второй раз' },
          { sectionId: 'sec:fires', actionTypeId: 'no-such-action', reason: 'мимо' },
          { key: 'sec:other::attack', reason: 'чужая секция' },
        ],
      }) + '\n```',
      catalog,
    );
    expect(parsed.picks).toHaveLength(1);
    expect(parsed.picks[0]!.key).toBe(first.key);
    expect(parsed.picks[0]!.reason).toBe('Допустимый вариант по сведениям стороны.');
    expect(parsed.dropped).toBe(3);
  });

  it('промпт даёт короткие номера и не разрешает пустой список', () => {
    const catalog = aiDecisionCatalog(rows());
    const messages = aiDecisionMessages(catalog);
    const user = String(messages.find(item => item.role === 'user')?.content);
    const system = String(messages[0]?.content);
    expect(catalog[0]!.n).toBe(1);
    for (const option of catalog) {
      expect(user).toContain(`${option.n}. ${option.label}`);
      expect(user).toContain(`Секция «${option.sectionTitle}»`);
      expect(user).toContain(option.sectionFacts);
    }
    expect(system).toContain('до 2 вариантов');
    expect(system).not.toContain('пустой список');
  });

  it('по секции принимаются основное и запасное решения, третье отбрасывается', () => {
    const base = aiDecisionCatalog(rows())[0]!;
    const catalog = [
      base,
      { ...base, n: 90, key: `${base.sectionId}::second`, actionTypeId: 'second' },
      { ...base, n: 91, key: `${base.sectionId}::third`, actionTypeId: 'third' },
    ];
    const parsed = parseAiDecisions({ decisions: [{ n: base.n, reason: 'a' }, { n: 90, reason: 'b' }, { n: 91, reason: 'c' }] }, catalog);
    expect(parsed.picks.map(pick => pick.key)).toEqual([base.key, `${base.sectionId}::second`]);
    expect(parsed.dropped).toBe(1);
  });
});
