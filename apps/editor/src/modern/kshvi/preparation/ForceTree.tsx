import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import type { ScenarioSide } from '../../../../../../packages/kshvi/src/scenario/sides';

export function ForceTree({ forces, sides = [], selectedId, onSelect, onAdd }: {
  forces: readonly ScenarioForce[];
  sides?: readonly ScenarioSide[];
  selectedId: string;
  onSelect(id: string): void;
  onAdd(): void;
}) {
  const groups = [...new Set(forces.map(force => force.identity.sideId || 'Без стороны'))];
  const sideName = (id: string) => sides.find(side => side.id === id)?.name ?? id;
  return <nav className="force-tree" aria-label="Подразделения сценария">
    <div className="force-tree-heading"><h3>Подразделения</h3><button type="button" onClick={onAdd}>Добавить силу</button></div>
    {!forces.length && <p>Силы ещё не добавлены. Создайте подразделение и свяжите его с объектом исходной карты.</p>}
    {groups.map(sideId => {
      const sideForces = forces.filter(force => (force.identity.sideId || 'Без стороны') === sideId);
      const nodeIds = [...new Set(sideForces.map(force => force.identity.nodeId || 'Без инстанции'))];
      return <section key={sideId}>
        <h4>{sideName(sideId)}</h4>
        {nodeIds.map(nodeId => {
          const members = sideForces.filter(force => (force.identity.nodeId || 'Без инстанции') === nodeId);
          const systemOnly = members.every(force => force.identity.nodeId === `node-${force.id}`);
          return <div key={nodeId}>
            {!systemOnly && <strong>{nodeId}</strong>}
            <ul>{members.map(force => <li key={force.id}>
              <button type="button" aria-pressed={selectedId === force.id} onClick={() => onSelect(force.id)}>{force.identity.type}</button>
            </li>)}</ul>
          </div>;
        })}
      </section>;
    })}
  </nav>;
}
