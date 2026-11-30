// @vitest-environment happy-dom
import { ACTION_TYPES } from '@def-ops/kshvi/command';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoundsEditor } from '../src/modern/kshvi/command/screens/decisions/BoundsEditor';
import { CommanderPanel } from '../src/modern/kshvi/command/screens/decisions/CommanderPanel';
import { ConflictList } from '../src/modern/kshvi/command/screens/decisions/ConflictList';
import { ProposalQueue } from '../src/modern/kshvi/command/screens/decisions/ProposalQueue';
import { ProposeMenu } from '../src/modern/kshvi/command/screens/decisions/ProposeMenu';
import { RejectMenu } from '../src/modern/kshvi/command/screens/decisions/RejectMenu';
import { fixtureClock, fixtureDecision, fixtureProjection, fixtureSection } from '../src/modern/kshvi/command/screens/decisions/fixtures';
import {
  acceptVariantCommands,
  copyForEditCommand,
  defaultBounds,
  returnCommand,
} from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import type { ConflictPair } from '../src/modern/kshvi/command/screens/decisions/model/conflicts';
import { ESCALATION_REASON_LABELS, REJECT_REASON_LABELS } from '../src/modern/kshvi/command/screens/decisions/model/labels';

afterEach(() => {
  cleanup();
});

const forecast = {
  successProbability: 0.7,
  lossesPersonnel: 150,
  resourceSpent: 2,
  durationMinutes: 60,
  affectedIndicatorIds: [] as string[],
  affectedSectionIds: [] as string[],
};

function commander() {
  return { userId: 'cmd', role: 'COMMANDER' as const, ownAreas: [] as const };
}

function officerFires() {
  return { userId: 'off-fires', role: 'STAFF_OFFICER' as const, ownAreas: ['FIRES'] as const };
}

function textInputs(container: HTMLElement) {
  return [...container.querySelectorAll('input, textarea, [contenteditable]')].filter(el =>
    el.tagName === 'TEXTAREA'
    || el.hasAttribute('contenteditable')
    || !['range', 'checkbox', 'radio'].includes((el as HTMLInputElement).type),
  );
}

describe('панель командующего и меню', () => {
  it('меню передачи: пять отметок без текста; без отметки кнопка отключена; обязательные основания отмечены и не снимаются', () => {
    const onSubmit = vi.fn();
    const { container, rerender } = render(
      <ProposeMenu suggested={[]} forced={[]} onSubmit={onSubmit} onCancel={vi.fn()} />,
    );
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);
    expect(textInputs(container)).toEqual([]);
    expect(screen.getByRole('button', { name: 'Передать командующему' })).toHaveProperty('disabled', true);

    rerender(
      <ProposeMenu
        suggested={['OUT_OF_BOUNDS']}
        forced={['OUT_OF_BOUNDS']}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    expect((screen.getByRole('checkbox', { name: 'Выход за границы' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Передать командующему' })).toHaveProperty('disabled', false);
    rerender(
      <ProposeMenu
        suggested={['DEADLINE']}
        forced={['OUT_OF_BOUNDS']}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Передать командующему' }));
    expect(onSubmit).toHaveBeenCalledWith(['DEADLINE', 'OUT_OF_BOUNDS']);
  });

  it('меню отклонения: пять причин радиокнопками, без отметки «Отклонить» отключена; нет текстовых полей', () => {
    const onSubmit = vi.fn();
    const { container } = render(<RejectMenu onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Отклонить' })).toHaveProperty('disabled', true);
    expect(textInputs(container)).toEqual([]);
    for (const label of Object.values(REJECT_REASON_LABELS)) {
      expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('radio', { name: REJECT_REASON_LABELS.TOO_RISKY }));
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));
    expect(onSubmit).toHaveBeenCalledWith('TOO_RISKY');
  });

  it('редактор границ: ползунки с единицами, флажки действий области, пустой выбор действий — ошибка и отключённая кнопка', () => {
    const initial = defaultBounds('blue', 'FIRES', ACTION_TYPES);
    const { container } = render(
      <BoundsEditor
        initial={{ ...initial, allowedActionTypeIds: [] }}
        actionTypes={ACTION_TYPES}
        submitLabel="Сохранить"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(container.textContent).toMatch(/Доля сил/);
    expect(container.textContent).toMatch(/%/);
    expect(container.textContent).toMatch(/Горизонт/);
    expect(container.textContent).toMatch(/мин/);
    expect(screen.getByTestId('bounds-errors').textContent).toContain('Выберите хотя бы одно действие');
    expect((screen.getByRole('button', { name: 'Сохранить' }) as HTMLButtonElement).disabled).toBe(true);
    expect(textInputs(container)).toEqual([]);
  });

  it('очередь: решения PROPOSED по срочности секции, основания видны русскими отметками', () => {
    const clock = fixtureClock();
    const urgent = fixtureSection({ id: 'sec-urgent', urgency: 0.95, title: 'Срочная' });
    const calm = fixtureSection({ id: 'sec-calm', urgency: 0.1, title: 'Спокойная' });
    const p1 = fixtureDecision({
      id: 'prop-calm',
      sectionId: 'sec-calm',
      status: 'PROPOSED',
      forecast,
      escalationReasons: ['HIGH_LOSSES'],
    });
    const p2 = fixtureDecision({
      id: 'prop-urgent',
      sectionId: 'sec-urgent',
      status: 'PROPOSED',
      forecast,
      escalationReasons: ['DEADLINE', 'CONFLICT'],
    });
    render(
      <ProposalQueue
        proposals={[p1, p2]}
        sections={[calm, urgent]}
        clock={clock}
        actor={commander()}
        actionTypes={ACTION_TYPES}
        areaBounds={fixtureProjection().areaBounds}
        onAccept={vi.fn()}
        onEdit={vi.fn()}
        onReject={vi.fn()}
        onReturn={vi.fn()}
      />,
    );
    const items = screen.getAllByTestId(/^proposal-prop-/);
    expect(items.map(el => el.getAttribute('data-testid'))).toEqual(['proposal-prop-urgent', 'proposal-prop-calm']);
    expect(screen.getByText(ESCALATION_REASON_LABELS.HIGH_LOSSES)).toBeTruthy();
    expect(screen.getByText(ESCALATION_REASON_LABELS.DEADLINE)).toBeTruthy();
    expect(screen.getByText(ESCALATION_REASON_LABELS.CONFLICT)).toBeTruthy();
  });

  it('«Принять» в очереди отправляет accept выбранного и reject сестёр с SUPERSEDED', () => {
    const onCommands = vi.fn();
    const chosen = fixtureDecision({ id: 'chosen', sectionId: 's1', status: 'PROPOSED', forecast });
    const sibling = fixtureDecision({ id: 'sib', sectionId: 's1', status: 'PROPOSED', forecast });
    render(
      <CommanderPanel
        actor={commander()}
        proposals={[chosen, sibling]}
        decisions={[chosen, sibling]}
        sections={[fixtureSection({ id: 's1' })]}
        clock={fixtureClock()}
        actionTypes={ACTION_TYPES}
        areaBounds={fixtureProjection().areaBounds}
        pairs={[]}
        sectionTitles={{ s1: 'Секция' }}
        newDraftId={() => 'new'}
        onCommands={onCommands}
        onOpenDraft={vi.fn()}
        onPropose={vi.fn()}
      />,
    );
    const acceptBtn = within(screen.getByTestId('proposal-chosen')).getByRole('button', { name: 'Принять' });
    fireEvent.click(acceptBtn);
    expect(onCommands).toHaveBeenCalledWith(acceptVariantCommands(chosen, [chosen, sibling]));
  });

  it('«Изменить» создаёт копию под новым id, исходное предложение остаётся в очереди', () => {
    const onOpenDraft = vi.fn();
    const original = fixtureDecision({ id: 'orig', sectionId: 's1', status: 'PROPOSED', forecast });
    render(
      <CommanderPanel
        actor={commander()}
        proposals={[original]}
        decisions={[original]}
        sections={[fixtureSection({ id: 's1' })]}
        clock={fixtureClock()}
        actionTypes={ACTION_TYPES}
        areaBounds={fixtureProjection().areaBounds}
        pairs={[]}
        sectionTitles={{ s1: 'Секция' }}
        newDraftId={() => 'copy-id'}
        onCommands={vi.fn()}
        onOpenDraft={onOpenDraft}
        onPropose={vi.fn()}
      />,
    );
    fireEvent.click(within(screen.getByTestId('proposal-orig')).getByRole('button', { name: 'Изменить' }));
    expect(onOpenDraft).toHaveBeenCalledWith(copyForEditCommand(original, 'copy-id', commander(), fixtureClock().now));
    expect(screen.getByTestId('proposal-orig')).toBeTruthy();
  });

  it('«Вернуть с границами» отправляет return с изменёнными границами области решения', () => {
    const onCommands = vi.fn();
    const decision = fixtureDecision({ id: 'ret', sectionId: 'sec:blue:fires', status: 'PROPOSED', forecast });
    const projection = fixtureProjection();
    render(
      <CommanderPanel
        actor={commander()}
        proposals={[decision]}
        decisions={[decision]}
        sections={projection.sections}
        clock={projection.clock}
        actionTypes={ACTION_TYPES}
        areaBounds={projection.areaBounds}
        pairs={[]}
        sectionTitles={{ 'sec:blue:fires': 'Огонь' }}
        newDraftId={() => 'x'}
        onCommands={onCommands}
        onOpenDraft={vi.fn()}
        onPropose={vi.fn()}
      />,
    );
    fireEvent.click(within(screen.getByTestId('proposal-ret')).getByRole('button', { name: 'Вернуть с границами' }));
    const editor = screen.getByTestId('bounds-editor');
    const range = editor.querySelector('input[type="range"]') as HTMLInputElement;
    fireEvent.change(range, { target: { value: '75' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Вернуть с границами' }));
    const expectedBounds = {
      ...projection.areaBounds[0]!,
      maxUnitShare: 0.75,
    };
    expect(onCommands).toHaveBeenCalledWith([returnCommand('ret', expectedBounds)]);
  });

  it('столкновения: причины русскими словами; командующий разрешает парой команд; офицер видит «Снять мой вариант» и «Передать», но не «Оставить это…»', () => {
    const a = fixtureDecision({ id: 'ca', sectionId: 'sec-a', status: 'PROPOSED', forecast, assembledBy: { userId: 'o', role: 'STAFF_OFFICER', area: 'FIRES' } });
    const b = fixtureDecision({ id: 'cb', sectionId: 'sec-b', status: 'PROPOSED', forecast, assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'LOGISTICS' } });
    const pair: ConflictPair = { id: 'ca|cb', a, b, kinds: ['UNIT', 'RESOURCE'], sharedUnitIds: ['u1'] };
    const sections = [
      fixtureSection({ id: 'sec-a', area: 'FIRES' }),
      fixtureSection({ id: 'sec-b', area: 'LOGISTICS' }),
    ];
    const onCommands = vi.fn();
    const { unmount } = render(
      <ConflictList
        pairs={[pair]}
        actor={commander()}
        sections={sections}
        titles={{ 'sec-a': 'Огонь', 'sec-b': 'Тыл' }}
        onCommands={onCommands}
        onPropose={vi.fn()}
      />,
    );
    expect(screen.getByText(/Одни и те же силы/)).toBeTruthy();
    expect(screen.getByText(/Один ресурс/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Оставить «Огонь»/ }));
    expect(onCommands).toHaveBeenCalled();
    unmount();

    const officerCommands = vi.fn();
    render(
      <ConflictList
        pairs={[pair]}
        actor={officerFires()}
        sections={sections}
        titles={{ 'sec-a': 'Огонь', 'sec-b': 'Тыл' }}
        onCommands={officerCommands}
        onPropose={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Оставить это, отклонить то' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Снять мой вариант' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Передать командующему' })).toBeTruthy();
  });

  it('в панели командующего, меню и редакторе границ нет текстовых полей', () => {
    const projection = fixtureProjection();
    const decision = fixtureDecision({ id: 'p1', sectionId: 'sec:blue:fires', status: 'PROPOSED', forecast });
    const { container: panel } = render(
      <CommanderPanel
        actor={commander()}
        proposals={[decision]}
        decisions={[decision]}
        sections={projection.sections}
        clock={projection.clock}
        actionTypes={ACTION_TYPES}
        areaBounds={projection.areaBounds}
        pairs={[]}
        sectionTitles={{ 'sec:blue:fires': 'Огонь' }}
        newDraftId={() => 'x'}
        onCommands={vi.fn()}
        onOpenDraft={vi.fn()}
        onPropose={vi.fn()}
      />,
    );
    expect(textInputs(panel)).toEqual([]);
    const { container: propose } = render(
      <ProposeMenu suggested={['DEADLINE']} forced={[]} onSubmit={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(textInputs(propose)).toEqual([]);
    const { container: bounds } = render(
      <BoundsEditor
        initial={defaultBounds('blue', 'FIRES', ACTION_TYPES)}
        actionTypes={ACTION_TYPES}
        submitLabel="Сохранить"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(textInputs(bounds)).toEqual([]);
  });

  it('пустой список причин столкновения — «Столкновение зафиксировано сервером»', () => {
    const a = fixtureDecision({ id: 'ea', sectionId: 's', forecast });
    const b = fixtureDecision({ id: 'eb', sectionId: 's', forecast });
    render(
      <ConflictList
        pairs={[{ id: 'ea|eb', a, b, kinds: [], sharedUnitIds: [] }]}
        actor={commander()}
        sections={[fixtureSection({ id: 's' })]}
        titles={{ s: 'Секция' }}
        onCommands={vi.fn()}
        onPropose={vi.fn()}
      />,
    );
    expect(screen.getByText('Столкновение зафиксировано сервером')).toBeTruthy();
  });
});