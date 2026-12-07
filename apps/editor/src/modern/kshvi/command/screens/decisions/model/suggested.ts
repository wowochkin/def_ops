import type { ActionType, AreaBounds, CommandUnit, DecisionSection, SideProjection } from '@def-ops/kshvi/command';
import { unitsForArea } from './availability';
import { resourceCeiling } from './bounds-check';
import { constructorReducer, type ConstructorState } from './constructor-state';
import { canEditArea, type ScreenActor } from './decision-actions';
import { geometryOptions } from './geometry-options';
import { typicalVariants } from './variants';

export type SuggestedVariant = Readonly<{
  label: string;
  unitsLabel: string;
  targetLabel: string | null;
  resourceLabel: string | null;
  /** Цель на карте не нашлась среди известного — её укажут в полном управлении. */
  needsTarget: boolean;
  state: ConstructorState;
}>;

export type SuggestedSection = Readonly<{
  section: DecisionSection;
  variants: readonly SuggestedVariant[];
}>;

const MAX_SECTIONS = 8;

/**
 * Движение сухопутных войск по направлениям ведёт план удара (стрелки направлений), а не карточки решений:
 * наступление, оборону, отход, перегруппировку, ввод эшелонов и резерва и форсирование он выдаёт сам или
 * отклоняет по занятости частей. В карточки попадает только то, что план не делает, — прикрытие фланга.
 */
export const PLANNED_BY_STRIKE_PLAN: ReadonlySet<string> = new Set([
  'attack', 'defend', 'regroup', 'commit-second-echelon', 'commit-strategic-reserve', 'cross-river', 'withdraw',
]);

/** Действия по противнику: цель берётся только из сведений о нём, а не по своим войскам. */
const ENEMY_TARGET_ACTIONS = new Set([
  'attack', 'missile-strike-node', 'artillery-fire-area', 'counter-battery', 'mlrs-salvo', 'air-strike',
  'drone-strike', 'loitering-strike', 'ew-suppress', 'confirm-contact', 'counter-recon', 'special-raid', 'sabotage-rear',
]);

/** Род войск, которым исполняется действие; действия без записи исполняет любая часть области. */
const SERVICE_FOR_ACTION: Readonly<Record<string, readonly CommandUnit['service'][]>> = {
  'missile-strike-node': ['MISSILE'],
  'artillery-fire-area': ['ARTILLERY'],
  'counter-battery': ['ARTILLERY'],
  'mlrs-salvo': ['ARTILLERY'],
  'artillery-reposition': ['ARTILLERY'],
  'air-strike': ['AIR'],
  'combat-air-patrol': ['AIR'],
  'air-cover': ['AIR'],
  'air-defense-cover': ['AIR_DEFENSE'],
  'air-defense-redeploy': ['AIR_DEFENSE'],
  'air-defense-infrastructure': ['AIR_DEFENSE'],
  'drone-recon-sweep': ['DRONES'],
  'drone-strike': ['DRONES'],
  'loitering-strike': ['DRONES'],
  'drone-cover': ['DRONES'],
  'ew-suppress': ['EW'],
  'ew-protect': ['EW'],
};

export function suggestedDecisions(input: Readonly<{
  projection: SideProjection;
  actor: ScreenActor;
  actionTypes: readonly ActionType[];
  newDraftId: () => string;
  poolFor(resource: NonNullable<ActionType['resource']>): number | null;
}>): readonly SuggestedSection[] {
  const { projection, actor } = input;
  const open = projection.sections
    .filter(section => section.status === 'OPEN' && canEditArea(actor, section.area))
    .sort((a, b) => {
      const da = a.deadlineAt ? Date.parse(a.deadlineAt) : Infinity;
      const db = b.deadlineAt ? Date.parse(b.deadlineAt) : Infinity;
      return da - db || b.urgency - a.urgency;
    })
    .slice(0, MAX_SECTIONS);

  return open.map(section => {
    const areaUnits = unitsForArea(projection.ownUnits, section.area, projection.decisions)
      .filter(unit => unit.personnel.strength > 0);
    const assignable = new Set(areaUnits.map(unit => unit.id));
    const bounds: AreaBounds | null = projection.areaBounds.find(
      item => item.sideId === projection.sideId && item.area === section.area,
    ) ?? null;
    const typical = typicalVariants({
      section,
      actionTypes: input.actionTypes.filter(item => !PLANNED_BY_STRIKE_PLAN.has(item.id)),
      areaUnits,
      clock: projection.clock,
      newDraftId: input.newDraftId,
    });
    const variants = typical.flatMap((variant): SuggestedVariant[] => {
      const actionType = input.actionTypes.find(item => item.id === variant.state.actionTypeId);
      if (!actionType) return [];
      if (bounds && !bounds.allowedActionTypeIds.includes(actionType.id)) return [];
      let state = variant.state;
      if (state.unitIds.some(id => !assignable.has(id))) {
        state = constructorReducer(state, { type: 'setUnits', unitIds: state.unitIds.filter(id => assignable.has(id)) }, input.actionTypes);
      }
      const services = SERVICE_FOR_ACTION[actionType.id];
      if (services && actionType.needsUnits) {
        const fitting = state.unitIds.filter(id => {
          const unit = projection.ownUnits.find(item => item.id === id);
          return unit !== undefined && services.includes(unit.service);
        });
        const extra = fitting.length > 0 ? [] : areaUnits
          .filter(unit => services.includes(unit.service) && unit.comms !== 'LOST')
          .slice(0, 1)
          .map(unit => unit.id);
        state = constructorReducer(state, { type: 'setUnits', unitIds: [...fitting, ...extra] }, input.actionTypes);
      }
      if (actionType.needsUnits && state.unitIds.length === 0) return [];
      let targetLabel: string | null = null;
      let needsTarget = false;
      if (actionType.target) {
        const contactIds = new Set(projection.contacts.map(contact => contact.id));
        const options = geometryOptions(actionType.target, projection);
        const option = ENEMY_TARGET_ACTIONS.has(actionType.id)
          ? options.find(item => contactIds.has(item.id))
          : options[0];
        if (option) {
          state = constructorReducer(state, { type: 'setGeometry', geometry: option.geometry }, input.actionTypes);
          targetLabel = option.label;
        } else {
          needsTarget = true;
        }
      }
      let resourceLabel: string | null = null;
      if (actionType.resource) {
        const ceiling = resourceCeiling(input.poolFor(actionType.resource), bounds, actor.role === 'COMMANDER');
        if (ceiling === null || ceiling < 1) return [];
        const amount = Math.max(1, Math.round(ceiling / 4));
        state = constructorReducer(state, { type: 'setResource', amount }, input.actionTypes);
        resourceLabel = String(amount);
      }
      const names = state.unitIds
        .map(id => projection.ownUnits.find(unit => unit.id === id)?.name)
        .filter((name): name is string => Boolean(name));
      return [{
        label: variant.label,
        unitsLabel: names.length === 0
          ? 'без назначения сил'
          : `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` и ещё ${names.length - 2}` : ''}`,
        targetLabel,
        resourceLabel,
        needsTarget,
        state,
      }];
    });
    return { section, variants };
  }).filter(row => row.variants.length > 0);
}
