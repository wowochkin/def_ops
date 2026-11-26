// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { CommandTreeStep } from '../src/modern/kshvi/preparation/CommandTreeStep';
import { ForcesStep } from '../src/modern/kshvi/preparation/ForcesStep';
import { ForceTree } from '../src/modern/kshvi/preparation/ForceTree';
import { createScenarioForce } from '../src/modern/kshvi/preparation/force-operations';

it('показывает незакрытую роль активного стыка', () => {
  render(<CommandTreeStep nodes={[{ id: 'a', parentId: null, trained: true }, { id: 'b', parentId: 'a', trained: true }]} edges={[{ from: 'a', to: 'b', active: true, playRole: null }]} />);
  expect(screen.getByText('На активном стыке a → b нужна роль розыгрыша')).toBeTruthy();
});

it('показывает четыре рабочие вкладки единой редакции сил и МТО', () => {
  render(<ForcesStep />);
  for (const title of ['Силы', 'Оснащение', 'Построение', 'Снабжение']) expect(screen.getByRole('tab', { name: title })).toBeTruthy();
});

it('показывает название стороны вместо её идентификатора', () => {
  const base = createScenarioForce('2030-01-01T00:00:00Z', 'force-1');
  const force = { ...base, identity: { ...base.identity, sideId: 'red', nodeId: 'node-force-1', type: '1-я бригада' } };
  render(<ForceTree forces={[force]} sides={[{ id: 'red', name: 'Красные', color: 'red' }]} selectedId="" onSelect={() => {}} onAdd={() => {}} />);
  expect(screen.getByText('Красные')).toBeTruthy();
  expect(screen.getByRole('button', { name: '1-я бригада' })).toBeTruthy();
  expect(screen.queryByText(/^red$/)).toBeNull();
  expect(screen.queryByText('node-force-1')).toBeNull();
});

it('оставляет в дереве общее название инстанции, если оно задано явно', () => {
  const at = '2030-01-01T00:00:00Z';
  const first = createScenarioForce(at, 'force-1');
  const second = createScenarioForce(at, 'force-2');
  const forces = [
    { ...first, identity: { ...first.identity, sideId: 'red', nodeId: 'hq-blue', type: '1-я бригада' } },
    { ...second, identity: { ...second.identity, sideId: 'red', nodeId: 'hq-blue', type: '2-я бригада' } },
  ];
  render(<ForceTree forces={forces} sides={[{ id: 'red', name: 'Красные', color: 'red' }]} selectedId="" onSelect={() => {}} onAdd={() => {}} />);
  expect(screen.getByText('hq-blue')).toBeTruthy();
});
