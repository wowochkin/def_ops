import { COMMAND_INDICATORS } from '@def-ops/kshvi/command';
import type {
  ActionType,
  AssembledDecision,
  CommandUnit,
  DecisionForecast,
  DecisionSection,
  OperationClock,
} from '@def-ops/kshvi/command';
import { unitAvailability } from './availability';
import { constructorReducer, initialConstructor, type ConstructorState } from './constructor-state';

export const MAX_COMPARE = 3;

const INDICATOR_BY_ID = new Map(COMMAND_INDICATORS.map(item => [item.id, item]));

export function variantsOfSection(
  section: DecisionSection,
  decisions: readonly AssembledDecision[],
): readonly AssembledDecision[] {
  return decisions.filter(item => item.sectionId === section.id && item.status !== 'REJECTED');
}

export function toggleCompare(selected: readonly string[], decisionId: string): readonly string[] {
  if (selected.includes(decisionId)) {
    return selected.filter(id => id !== decisionId);
  }
  if (selected.length >= MAX_COMPARE) return selected;
  return [...selected, decisionId];
}

export type VariantColumn = Readonly<{
  decisionId: string;
  title: string;
  status: AssembledDecision['status'];
  forecast: DecisionForecast | null;
  indicators: readonly Readonly<{ indicatorId: string; title: string; unit: string }>[];
  sectionTitles: readonly string[];
  feasibility: AssembledDecision['feasibility'];
  conflicts: number;
}>;

function actionTitle(actionTypes: readonly ActionType[], actionTypeId: string): string {
  return actionTypes.find(item => item.id === actionTypeId)?.title ?? 'неизвестно';
}

export function compareColumns(
  ids: readonly string[],
  decisions: readonly AssembledDecision[],
  actionTypes: readonly ActionType[],
  sections: readonly DecisionSection[],
): readonly VariantColumn[] {
  const byId = new Map(decisions.map(item => [item.id, item]));
  const sectionById = new Map(sections.map(item => [item.id, item]));

  return ids.flatMap(id => {
    const decision = byId.get(id);
    if (!decision) return [];

    const indicatorIds = decision.forecast?.affectedIndicatorIds ?? [];
    const indicators = indicatorIds.flatMap(indicatorId => {
      const catalog = INDICATOR_BY_ID.get(indicatorId);
      if (!catalog) return [];
      return [{ indicatorId, title: catalog.title, unit: catalog.unit }];
    });

    const sectionTitles = (decision.forecast?.affectedSectionIds ?? []).flatMap(sectionId => {
      const section = sectionById.get(sectionId);
      return section ? [section.title] : [];
    });

    return [
      {
        decisionId: decision.id,
        title: actionTitle(actionTypes, decision.actionTypeId),
        status: decision.status,
        forecast: decision.forecast,
        indicators,
        sectionTitles,
        feasibility: decision.feasibility,
        conflicts: decision.conflictsWith.length,
      },
    ];
  });
}

export type TypicalVariant = Readonly<{ label: string; state: ConstructorState }>;

export function typicalVariants(
  input: Readonly<{
    section: DecisionSection;
    actionTypes: readonly ActionType[];
    areaUnits: readonly CommandUnit[];
    clock: OperationClock;
    newDraftId: () => string;
  }>,
): readonly TypicalVariant[] {
  const areaTypes = input.actionTypes.filter(item => item.area === input.section.area).slice(0, 3);

  const eligible = input.areaUnits
    .map(unit => ({ unit, availability: unitAvailability(unit, null) }))
    .filter(row => !row.availability.busy && row.availability.comms !== 'LOST')
    .sort((left, right) => {
      const ls = left.availability.strengthShare;
      const rs = right.availability.strengthShare;
      if (ls === null && rs === null) return 0;
      if (ls === null) return 1;
      if (rs === null) return -1;
      return rs - ls;
    });

  const pickCount = Math.ceil(eligible.length / 2);
  const pickedIds = eligible.slice(0, pickCount).map(row => row.unit.id);

  return areaTypes.map(actionType => {
    let state = initialConstructor({
      draftId: input.newDraftId(),
      section: input.section,
      clock: input.clock,
    });
    state = constructorReducer(state, { type: 'chooseAction', actionType }, input.actionTypes);
    const unitIds =
      actionType.needsUnits && pickedIds.length === 0
        ? []
        : actionType.needsUnits
          ? pickedIds.slice(0, Math.max(1, pickedIds.length))
          : [];
    if (unitIds.length > 0) {
      state = constructorReducer(state, { type: 'setUnits', unitIds }, input.actionTypes);
    }
    return { label: actionType.title, state };
  });
}