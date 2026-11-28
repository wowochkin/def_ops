// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyPreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { CommandScenarioStep } from '../src/modern/kshvi/preparation/command/CommandScenarioStep';

afterEach(cleanup);
const at = '2030-01-01T06:00:00Z';

it('создаёт раздел проведения по кнопке', () => {
  const onChange = vi.fn();
  render(<CommandScenarioStep draft={emptyPreparationDraft(at)} onChange={onChange} />);
  expect(screen.getByText('В подготовке нет раздела «Проведение»')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Создать раздел проведения' }));
  expect(onChange.mock.calls[0][0].command.modes).toEqual(['TEAM_VS_COMPUTER']);
});

it('показывает причины неготовности и включает режим двух команд', () => {
  const onChange = vi.fn();
  const draft = emptyPreparationDraft(at);
  const { rerender } = render(<CommandScenarioStep draft={draft} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Создать раздел проведения' }));
  const created = onChange.mock.calls[0][0];
  rerender(<CommandScenarioStep draft={created} onChange={onChange} />);
  expect(screen.getByText('Сторона «Красные» играбельна, но у неё нет направлений')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Команда против команды' }));
  expect(onChange.mock.calls.at(-1)![0].command.modes).toEqual(['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']);
});

it('плановый показатель выбирается из каталога с единицей', () => {
  const draft = emptyPreparationDraft(at);
  const onChange = vi.fn();
  const { rerender } = render(<CommandScenarioStep draft={draft} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Создать раздел проведения' }));
  rerender(<CommandScenarioStep draft={onChange.mock.calls[0][0]} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Добавить плановый показатель' }));
  const select = screen.getByLabelText('Показатель') as HTMLSelectElement;
  expect(select.options.length).toBeGreaterThanOrEqual(40);
  expect(Array.from(select.options).some(option => option.text.includes('(чел.)'))).toBe(true);
});