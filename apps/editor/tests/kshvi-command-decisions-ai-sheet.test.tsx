// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiSheet } from '../src/modern/kshvi/command/screens/decisions/AiSheet';
import { aiDecisionCatalog } from '../src/modern/kshvi/command/screens/decisions/model/ai-decisions';
import { useAiDecisions } from '../src/modern/kshvi/command/screens/decisions/model/useAiDecisions';
import { ACTION_TYPES } from '@def-ops/kshvi/command';
import { fixtureProjection, fixtureSection, fixtureUnit } from '../src/modern/kshvi/command/screens/decisions/fixtures';
import { buildSheetPlot } from '../src/modern/kshvi/command/screens/decisions/model/ai-plot';
import { suggestedDecisions } from '../src/modern/kshvi/command/screens/decisions/model/suggested';

function plotFixture(phase: 'drawing' | 'ready' | 'down') {
  return buildSheetPlot({
    phase,
    own: [{ at: [30.2, 50.1] }],
    enemy: [{ at: [30.5, 50.3] }],
    strike: phase === 'ready'
      ? { from: [30.2, 50.1], to: [30.5, 50.3], label: 'Огонь артиллерии по району' }
      : null,
  });
}

afterEach(() => cleanup());

describe('лист решения', () => {
  it('пока выбора нет, на листе свои и противник, без стрелки', () => {
    const { container } = render(<AiSheet phase="drawing" plot={plotFixture('drawing')} />);
    const sheet = screen.getByTestId('ai-decision-sheet');
    expect(sheet.getAttribute('data-phase')).toBe('drawing');
    expect(container.querySelector('.kshvi-ai-stroke')).toBeNull();
    expect(container.querySelectorAll('.kshvi-ai-own').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.kshvi-ai-enemy').length).toBeGreaterThan(0);
    expect(sheet.textContent).toContain('Свои и сведения о противнике');
    expect(sheet.textContent).not.toContain('калька');
    expect(sheet.textContent).not.toContain('20 км');
  });

  it('после выбора стрелка идёт от своих сил к цели, масштаб по расстоянию', () => {
    const { container } = render(<AiSheet phase="ready" plot={plotFixture('ready')} />);
    const stroke = container.querySelector('.kshvi-ai-stroke');
    expect(stroke?.getAttribute('d')?.length ?? 0).toBeGreaterThan(8);
    expect(container.textContent).toContain('Огонь артиллерии по району');
    expect(container.textContent).toMatch(/\d+ км/);
    expect(container.textContent).not.toContain('20 км');
  });

  it('выбор модели один раз передаётся в подготовку', async () => {
    const rows = suggestedDecisions({
      projection: fixtureProjection({
        sections: [fixtureSection({ id: 'sec:fires', area: 'FIRES', title: 'Огонь' })],
        ownUnits: [fixtureUnit({ id: 'a1', service: 'ARTILLERY', name: 'Арт 1' })],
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
      actor: { userId: 'off-fires', role: 'STAFF_OFFICER', ownAreas: ['FIRES'] },
      actionTypes: ACTION_TYPES,
      newDraftId: () => 'draft-ai',
      poolFor: () => 40,
    });
    const catalog = aiDecisionCatalog(rows);
    const artillery = catalog.find(item => item.actionTypeId === 'artillery-fire-area');
    expect(artillery).toBeDefined();
    const ask = vi.fn(async () => ({ decisions: [{ key: artillery!.key, reason: 'свежий контакт' }] }));
    const seen: { current: ReturnType<typeof useAiDecisions> | null } = { current: null };

    function Host(props: Readonly<{ catalog: typeof catalog }>): null {
      seen.current = useAiDecisions({ enabled: true, catalog: props.catalog, ask });
      return null;
    }

    const view = render(<Host catalog={catalog} />);
    await waitFor(() => expect(seen.current?.phase).toBe('ready'));
    expect(seen.current?.picks[0]?.state.actionTypeId).toBe('artillery-fire-area');
    expect(seen.current?.picks[0]?.state.unitIds).toEqual(artillery!.state.unitIds);
    // Состав секций поменялся — модель не переспрашивается, пока её не попросят.
    view.rerender(<Host catalog={catalog.slice(0, -1).length ? catalog.slice(0, -1) : catalog} />);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
