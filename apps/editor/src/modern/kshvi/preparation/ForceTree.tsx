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
  const sideColor = (id: string) => {
    const found = sides.find(side => side.id === id)?.color ?? id;
    if (found === 'red' || id.startsWith('red')) return 'red';
    if (found === 'blue' || id.startsWith('blue')) return 'blue';
    return 'neutral';
  };
  return <nav className="force-tree" aria-label="Подразделения сценария">
    <div className="force-tree-heading"><h3>Подразделения</h3><button type="button" className="kshvi-primary" onClick={onAdd}>Добавить силу</button></div>
    {!forces.length && <p className="force-tree-empty">Силы ещё не добавлены. Создайте подразделение или нанесите знаки на исходную карту.</p>}
    {groups.map(sideId => {
      const sideForces = forces.filter(force => (force.identity.sideId || 'Без стороны') === sideId);
      const nodeIds = [...new Set(sideForces.map(force => force.identity.nodeId || 'Без инстанции'))];
      return <section className="force-tree-side" data-side-tone={sideColor(sideId)} key={sideId}>
        <h4><span className="force-side-dot" aria-hidden="true" />{sideName(sideId)} <small>({sideForces.length})</small></h4>
        <div className="force-tree-nodes">
          {nodeIds.map(nodeId => {
            const members = sideForces.filter(force => (force.identity.nodeId || 'Без инстанции') === nodeId);
            const systemOnly = members.every(force => force.identity.nodeId === `node-${force.id}`);
            return <div className="force-tree-group" key={nodeId}>
              {!systemOnly && <strong>{nodeId}</strong>}
              <ul>{members.map(force => <li key={force.id}>
                <button type="button" aria-pressed={selectedId === force.id} onClick={() => onSelect(force.id)}>{force.identity.type}</button>
              </li>)}</ul>
            </div>;
          })}
        </div>
      </section>;
    })}
  </nav>;
}
