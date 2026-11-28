// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AutonomyEditor } from '../src/modern/kshvi/preparation/AutonomyEditor';
import { CatalogBrowser } from '../src/modern/kshvi/preparation/CatalogBrowser';
import type { AutonomyCatalogItem } from '../src/modern/kshvi/kshvi-api';
import { RehearsalReport } from '../src/modern/kshvi/preparation/RehearsalReport';
import { AutonomyMonitor } from '../src/modern/kshvi/conduct/AutonomyMonitor';
import { AgentAssignmentPanel } from '../src/modern/kshvi/conduct/AgentAssignmentPanel';
import { AgentDecisionTraceView } from '../src/modern/kshvi/conduct/AgentDecisionTraceView';
import { InterventionDialog } from '../src/modern/kshvi/conduct/InterventionDialog';

afterEach(cleanup);

const mediumProfile = { version: 1, level: 'MEDIUM' as const, categories: [{ category: 'RECONNAISSANCE', intensity: 4, maxSeverity: 2 }] };

it('объясняет нулевую интенсивность и не отменяет плановые вводные', () => {
  render(<AutonomyEditor profile={mediumProfile} />);
  fireEvent.change(screen.getByLabelText('Интенсивность разведки'), { target: { value: '0' } });
  expect(screen.getByText('Вероятностные события разведки отключены; плановые и реактивные сохранены')).toBeTruthy();
});

it('объясняет, почему событие не выбирается, и прячет проверку механизма', () => {
  const base = {
    version: 1, baseWeight: 1, severity: { cost: 1 }, preconditions: [], effects: [],
    provenance: { type: 'TRAINING_ASSUMPTION', statement: 'допущение', rationale: 'учебное', approvedBy: 'автор' },
  };
  const items = [
    { availability: 'UNAVAILABLE', reasons: ['NO_ELIGIBLE_CANDIDATES'], template: { ...base, templateId: 'settlements-01', category: 'settlements', title: 'Отключение света', description: 'Пункт теряет электроснабжение.', learningQuestion: 'Как учесть свет?' } },
    { availability: 'UNAVAILABLE', reasons: ['PRECONDITION_FAILED'], template: { ...base, templateId: 'control-20-domain-key-collision', category: 'control', title: 'Конфликт доменного ключа повторной команды', description: 'Две попытки с одним ключом.', learningQuestion: 'Как защитить идемпотентность?' } },
  ] as unknown as AutonomyCatalogItem[];
  render(<CatalogBrowser items={items} />);
  const playable = screen.getByText('Отключение света').closest('article')!;
  expect(playable.querySelector('summary')!.textContent).toContain('Населённые пункты');
  expect(playable.querySelector('summary')!.textContent).toContain('не выбирается');
  expect(playable.querySelector('summary')!.textContent).toContain('нет объекта и фактов');
  expect(playable.querySelector('summary')!.textContent).not.toContain('Учебный вопрос');
  const service = screen.getByText(/Учёт данных и проверки программы/).closest('details')!;
  expect(service.textContent).toContain('Конфликт доменного ключа');
  expect(service.querySelector(':scope > summary')!.textContent).not.toContain('идемпотент');
  expect(service.open).toBe(false);
});

it('показывает полный каталог и репетицию причин отклонений', () => {
  render(<><CatalogBrowser total={240} categories={12} operations={48} /><RehearsalReport attempts={[{ category: 'CONTROL', selected: null, reason: 'NO_ELIGIBLE_TEMPLATE' }]} /></>);
  expect(screen.getByText('240 событий · 12 категорий · 48 операций')).toBeTruthy();
  expect(screen.getByText('Нет допустимого шаблона; попытка сохранена')).toBeTruthy();
});

it('показывает пустую попытку планировщика, а не только успешные события', () => {
  render(<AutonomyMonitor attempts={[{ id: 'a1', category: 'ENVIRONMENT', selectedTemplateId: null, reason: 'UNKNOWN_REQUIRED_PRECONDITION' }]} />);
  expect(screen.getByText('Пустая попытка: обязательное значение неизвестно')).toBeTruthy();
});

it('перехватывает посредника без отката и объясняет выбор и альтернативы', () => {
  render(<><AgentAssignmentPanel mode="DELEGATED" currentTask="Подготовка распоряжения" authorities={['document.issue']} /><AgentDecisionTraceView selected="issue-order" alternatives={['wait', 'request-data']} unknown={['observation']} /><InterventionDialog currentAction="Выдача распоряжения" onConfirm={() => undefined} /></>);
  expect(screen.getByText('DELEGATED')).toBeTruthy();
  expect(screen.getByText('Выбрано: issue-order')).toBeTruthy();
  expect(screen.getByText('Альтернативы отклонены: wait, request-data')).toBeTruthy();
  expect(screen.getByText('Неизвестные данные: observation')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Перехватить управление' }));
  expect(screen.getByText('Мир не откатывается; дальнейшие действия подписывает человек')).toBeTruthy();
});
