import {
  ACTION_TYPES,
  COMMAND_INDICATORS,
  DECISION_RULES,
  STAFF_AREAS,
  TYPICAL_VARIANT_USER,
  type ActionType,
  type AssembledDecision,
  type DecisionCommand,
  type DecisionSection,
  type SideProjection,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CommandBusMsg } from '../../command-bus';
import type { RoomArea } from '../../room-types';
import { readRoomSelection } from '../../room-selection';
import type { DecisionsScreenDeps } from './decisions-adapter';
import { unitsForArea } from './model/availability';
import {
  acceptVariantCommands,
  acceptVerdict,
  canEditArea,
  copyForEditCommand,
  forcedReasons,
  proposeCommand,
  suggestedReasons,
  type ScreenActor,
} from './model/decision-actions';
import { conflictPairs, type ConflictPair } from './model/conflicts';
import {
  constructorReducer,
  initialConstructor,
  stateFromDecision,
  toAssembleCommand,
  type ConstructorAction,
  type ConstructorState,
} from './model/constructor-state';
import { reviewBoundsIssues } from './steps/ReviewStep';
import {
  areaSummary,
  sortSections,
  type AreaSummary,
} from './model/section-model';
import { panelFromShortcut, resolveShortcut, type StaffAreaIdOrCommander } from './model/shortcuts';
import {
  compareColumns,
  typicalVariants,
  variantsOfSection,
} from './model/variants';
import { createDraftSaver, type SaveState } from './ports/draft-saver';
import { createHighlighter } from './ports/highlighter';
import { createMapPicker } from './ports/map-picker';
import { useProjectionChanges } from './useProjectionChanges';
import { suggestedDecisions } from './model/suggested';

type ConstructorMap = Readonly<Record<string, ConstructorState>>;

type MenuState =
  | null
  | Readonly<{ kind: 'propose'; sectionId: string }>
  | Readonly<{ kind: 'reject'; decisionId: string }>;

function poolFromProjection(
  projection: SideProjection,
  resource: NonNullable<ActionType['resource']>,
): number | null {
  const units = projection.ownUnits;
  switch (resource) {
    case 'MISSILES':
      return units
        .filter(unit => unit.service === 'MISSILE')
        .reduce((sum, unit) => sum + (unit.stocks.ammoSalvos ?? 0), 0);
    case 'AMMO_SALVOS':
      return units
        .filter(unit => unit.service === 'ARTILLERY')
        .reduce((sum, unit) => sum + (unit.stocks.ammoSalvos ?? 0), 0);
    case 'DRONES':
      return units
        .filter(unit => unit.service === 'DRONES')
        .reduce(
          (sum, unit) => sum + Object.values(unit.equipment).reduce((n, row) => n + row.ready, 0),
          0,
        );
    case 'SORTIES':
      return units
        .filter(unit => unit.service === 'AIR')
        .reduce(
          (sum, unit) => sum + Object.values(unit.equipment).reduce((n, row) => n + row.ready, 0),
          0,
        );
    case 'SUPPLY_TONS':
      return units
        .filter(unit => unit.service === 'LOGISTICS')
        .reduce((sum, unit) => {
          const ready = Object.values(unit.equipment).reduce((count, row) => count + row.ready, 0);
          return sum + ready * DECISION_RULES.pools.tonsPerReadyTruck;
        }, 0);
    default:
      return null;
  }
}

export function draftForAction(
  decisions: readonly AssembledDecision[],
  sectionId: string,
  userId: string,
  explicitId?: string,
): AssembledDecision | null {
  const open = decisions.filter(
    item => item.sectionId === sectionId && (item.status === 'DRAFT' || item.status === 'PROPOSED'),
  );
  if (explicitId) return open.find(item => item.id === explicitId) ?? null;
  const own = open.find(
    item => item.assembledBy.userId === userId && item.assembledBy.userId !== TYPICAL_VARIANT_USER,
  );
  if (own) return own;
  const proposed = open.find(
    item => item.status === 'PROPOSED' && item.assembledBy.userId !== TYPICAL_VARIANT_USER,
  );
  if (proposed) return proposed;
  return (
    open.find(
      item => item.assembledBy.userId !== TYPICAL_VARIANT_USER && item.assembledBy.role !== 'AGENT',
    ) ?? null
  );
}

function buildDraftView(input: Readonly<{
  projection: SideProjection;
  actor: ScreenActor;
  section: DecisionSection;
  decision: AssembledDecision;
  stored: ConstructorState | undefined;
}>): Readonly<{
  boundsIssues: ReturnType<typeof reviewBoundsIssues>;
  verdict: ReturnType<typeof acceptVerdict>;
  suggested: ReturnType<typeof suggestedReasons>;
  forced: ReturnType<typeof forcedReasons>;
}> {
  const state =
    input.stored
    ?? stateFromDecision(input.decision, input.section, input.projection.clock, 'SERVER_DRAFT');
  const actionType = state.actionTypeId
    ? ACTION_TYPES.find(item => item.id === state.actionTypeId) ?? null
    : null;
  const bounds =
    input.projection.areaBounds.find(
      item => item.sideId === input.projection.sideId && item.area === input.section.area,
    ) ?? null;
  const areaUnits = unitsForArea(input.projection.ownUnits, input.section.area, input.projection.decisions);
  const boundsIssues = [...reviewBoundsIssues({
    bounds,
    actionType,
    state,
    areaUnits,
    resourcePool:
      actionType?.resource !== null && actionType?.resource !== undefined
        ? poolFromProjection(input.projection, actionType.resource)
        : null,
    clock: input.projection.clock,
  })];
  if (
    bounds
    && input.decision.forecast
    && input.decision.forecast.durationMinutes > bounds.maxHorizonMinutes
    && !boundsIssues.some(item => item.code === 'HORIZON')
  ) {
    boundsIssues.push({
      code: 'HORIZON',
      text: 'Горизонт решения превышает допустимый предел области',
    });
  }
  if (
    bounds
    && areaUnits.length > 0
    && state.unitIds.length / areaUnits.length > bounds.maxUnitShare
    && !boundsIssues.some(item => item.code === 'UNIT_SHARE')
  ) {
    boundsIssues.push({
      code: 'UNIT_SHARE',
      text: 'Доля сил превышает допустимый предел области',
    });
  }
  const selectedStrength = areaUnits
    .filter(unit => state.unitIds.includes(unit.id))
    .reduce((sum, unit) => sum + unit.personnel.strength, 0);
  const sections = input.projection.sections;
  return {
    boundsIssues,
    verdict: acceptVerdict({
      actor: input.actor,
      decision: input.decision,
      section: input.section,
      boundsIssues,
      selectedStrength,
      sections,
    }),
    suggested: suggestedReasons({
      decision: input.decision,
      section: input.section,
      clock: input.projection.clock,
      boundsIssues,
      selectedStrength,
      sections,
    }),
    forced: forcedReasons(input.decision, boundsIssues),
  };
}

function updateConstructor(
  map: ConstructorMap,
  sectionId: string,
  action: ConstructorAction,
): ConstructorMap {
  const current = map[sectionId];
  if (!current) return map;
  return {
    ...map,
    [sectionId]: constructorReducer(current, action, ACTION_TYPES),
  };
}

export function useDecisionsScreen(deps: DecisionsScreenDeps) {
  const projection = deps.projection;
  const actor = deps.actor;

  const bootFocus = useRef<RoomArea | null>(null);
  if (bootFocus.current === null && projection) {
    bootFocus.current = readRoomSelection(projection.sessionId, projection.sideId).focusedArea;
  }

  const [activePanel, setActivePanel] = useState<StaffAreaIdOrCommander>(
    () => (bootFocus.current ?? STAFF_AREAS[0]) as StaffAreaIdOrCommander,
  );
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [openConstructorSectionId, setOpenConstructorSectionId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<readonly string[]>([]);
  const [menu, setMenu] = useState<MenuState>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [constructors, setConstructors] = useState<ConstructorMap>({});
  const [saveBySection, setSaveBySection] = useState<
    Readonly<Record<string, Readonly<{ state: SaveState; error: string | null }>>>
  >({});

  const focusEcho = useRef(false);
  const saverRef = useRef<ReturnType<typeof createDraftSaver> | null>(null);

  // Принятое (или переданное) решение больше не черновик: сервер не даст его переписать,
  // поэтому конструктор продолжает с теми же значениями под новым черновиком.
  const constructorsRef = useRef(constructors);
  constructorsRef.current = constructors;
  const settledKey = (projection?.decisions ?? [])
    .filter(decision => decision.status !== 'DRAFT').map(decision => decision.id).join('|');
  useEffect(() => {
    const settled = new Set(settledKey.split('|').filter(Boolean));
    if (settled.size === 0) return;
    const changed = Object.keys(constructors).filter(sectionId => settled.has(constructors[sectionId]!.draftId));
    if (changed.length === 0) return;
    setConstructors(prev => {
      const next = { ...prev };
      for (const sectionId of changed) {
        if (next[sectionId] && settled.has(next[sectionId]!.draftId)) next[sectionId] = { ...next[sectionId]!, draftId: deps.newDraftId() };
      }
      return next;
    });
    setSaveBySection(prev => {
      const next = { ...prev };
      for (const sectionId of changed) delete next[sectionId];
      return next;
    });
  }, [settledKey, constructors, deps.newDraftId]);
  const pendingOffline = useRef(new Map<string, Extract<DecisionCommand, { type: 'assemble' }>>());
  const pickerRef = useRef<ReturnType<typeof createMapPicker> | null>(null);
  const highlighterRef = useRef<ReturnType<typeof createHighlighter> | null>(null);

  const { flashSectionIds } = useProjectionChanges(
    projection,
    actor ?? { userId: '', role: 'COMMANDER', ownAreas: [] },
  );

  useEffect(() => {
    const saver = createDraftSaver(deps.port, {
      onState: (sectionId, state, error) => {
        setSaveBySection(prev => ({ ...prev, [sectionId]: { state, error } }));
      },
    });
    saverRef.current = saver;
    return () => {
      saver.dispose();
      saverRef.current = null;
    };
  }, [deps.port]);

  useEffect(() => {
    const picker = createMapPicker(deps.bus);
    pickerRef.current = picker;
    const highlighter = createHighlighter(deps.bus);
    highlighterRef.current = highlighter;
    return () => {
      picker.dispose();
      pickerRef.current = null;
      highlighterRef.current = null;
    };
  }, [deps.bus, deps.port]);

  useEffect(() => {
    if (deps.connection !== 'LIVE') return;
    const saver = saverRef.current;
    if (!saver || pendingOffline.current.size === 0) return;
    for (const [sectionId, cmd] of pendingOffline.current) saver.schedule(sectionId, cmd);
    pendingOffline.current.clear();
  }, [deps.connection]);

  const sections = projection?.sections ?? [];
  const decisions = projection?.decisions ?? [];

  const setPanel = useCallback(
    (panel: StaffAreaIdOrCommander) => {
      setActivePanel(panel);
      setMenu(null);
      setSelectedSectionId(prev => {
        if (panel === 'COMMANDER') return prev;
        const ctorSection = openConstructorSectionId
          ? sections.find(item => item.id === openConstructorSectionId)
          : undefined;
        if (ctorSection && ctorSection.area === panel) return openConstructorSectionId;
        const current = prev ? sections.find(item => item.id === prev) : undefined;
        if (current?.area === panel) return prev;
        const first = sections.find(item => item.area === panel && item.status === 'OPEN');
        return first?.id ?? prev;
      });
      if (!focusEcho.current) {
        deps.bus.send({ type: 'focusArea', area: panel });
      }
    },
    [deps.bus, openConstructorSectionId, sections],
  );

  useEffect(() => {
    return deps.bus.on((msg: CommandBusMsg) => {
      if (msg.type === 'focusArea') {
        focusEcho.current = true;
        setPanel(msg.area);
        queueMicrotask(() => {
          focusEcho.current = false;
        });
        return;
      }
      if (msg.type === 'openDraft' && projection) {
        const decision = projection.decisions.find(item => item.id === msg.decisionId);
        const section = decision
          ? projection.sections.find(item => item.id === decision.sectionId)
          : undefined;
        if (!decision || !section) return;
        setActivePanel(section.area);
        setSelectedSectionId(section.id);
        setOpenConstructorSectionId(section.id);
        setConstructors(prev => {
          if (prev[section.id]) return prev;
          return {
            ...prev,
            [section.id]: stateFromDecision(decision, section, projection.clock, 'SERVER_DRAFT'),
          };
        });
      }
    });
  }, [deps.bus, projection, setPanel]);

  const scheduleSave = useCallback(
    (sectionId: string, state: ConstructorState) => {
      if (!projection || !actor) return;
      const cmd = toAssembleCommand(state, {
        sideId: projection.sideId,
        actor: { userId: actor.userId, role: actor.role },
        clock: projection.clock,
      });
      if (!cmd) {
        pendingOffline.current.delete(sectionId);
        return;
      }
      if (deps.connection !== 'LIVE') {
        pendingOffline.current.set(sectionId, cmd);
        return;
      }
      pendingOffline.current.delete(sectionId);
      saverRef.current?.schedule(sectionId, cmd);
    },
    [actor, deps.connection, projection],
  );

  const dispatchConstructor = useCallback(
    (sectionId: string, action: ConstructorAction) => {
      setConstructors(prev => {
        const next = updateConstructor(prev, sectionId, action);
        const state = next[sectionId];
        if (state) scheduleSave(sectionId, state);
        return next;
      });
    },
    [scheduleSave],
  );

  const sectionTitles = useMemo(
    () => Object.fromEntries(sections.map(section => [section.id, section.title])),
    [sections],
  );

  const wallSections = useMemo(
    () => sortSections(sections, projection!.clock),
    [projection, sections],
  );

  const visibleSections = useMemo(() => {
    if (activePanel === 'COMMANDER') return wallSections;
    return wallSections.filter(section => section.area === activePanel);
  }, [activePanel, wallSections]);

  const selectedSection: DecisionSection | null = useMemo(() => {
    const id =
      selectedSectionId
      ?? visibleSections.find(item => item.status === 'OPEN')?.id
      ?? null;
    if (!id) return null;
    return sections.find(item => item.id === id) ?? null;
  }, [sections, selectedSectionId, visibleSections]);

  const summaries: readonly AreaSummary[] = useMemo(() => {
    if (!projection) return [];
    return STAFF_AREAS.map(area => areaSummary(area, sections, decisions, projection.clock));
  }, [decisions, projection, sections]);

  const commanderWaiting = useMemo(
    () => decisions.filter(item => item.status === 'PROPOSED').length,
    [decisions],
  );

  const conflictList: readonly ConflictPair[] = useMemo(
    () => (projection ? conflictPairs(decisions, ACTION_TYPES) : []),
    [decisions, projection],
  );

  const incompleteDrafts = useMemo((): Readonly<Record<string, string>> => {
    if (!projection) return {};
    const map: Record<string, string> = {};
    for (const section of sections) {
      if (constructors[section.id]) continue;
      const draft = decisions.find(
        item =>
          item.sectionId === section.id
          && item.status === 'DRAFT'
          && item.assembledBy.role !== 'AGENT',
      );
      if (!draft) continue;
      map[section.id] =
        ACTION_TYPES.find(item => item.id === draft.actionTypeId)?.title ?? 'неизвестно';
    }
    return map;
  }, [constructors, decisions, projection, sections]);

  const sendCommands = useCallback(
    async (commands: readonly DecisionCommand[]) => {
      if (deps.connection === 'RECONNECTING') return;
      setCommandError(null);
      for (const command of commands) {
        try {
          await deps.port.send(command);
        } catch (err) {
          setCommandError(err instanceof Error ? err.message : String(err));
          return;
        }
      }
    },
    [deps.connection, deps.port, projection],
  );

  const flushDraft = useCallback(async (sectionId: string): Promise<boolean> => {
    if (deps.connection !== 'LIVE') return false;
    const saver = saverRef.current;
    const held = pendingOffline.current.get(sectionId);
    if (held) {
      if (!saver) return false;
      saver.schedule(sectionId, held);
      pendingOffline.current.delete(sectionId);
    }
    if (!saver) return true;
    return saver.flush(sectionId);
  }, [deps.connection]);

  const flushAndSend = useCallback(
    async (sectionId: string, command: DecisionCommand) => {
      if (deps.connection === 'RECONNECTING') return false;
      const needsFlush =
        command.type === 'assemble' || command.type === 'accept' || command.type === 'propose';
      if (needsFlush) {
        const ok = await flushDraft(sectionId);
        if (!ok) return false;
      }
      await sendCommands([command]);
      return true;
    },
    [deps.connection, flushDraft, sendCommands],
  );

  const activeDraft = useMemo((): AssembledDecision | null => {
    if (!selectedSection || !actor) return null;
    const storedId = constructors[selectedSection.id]?.draftId;
    if (storedId) return draftForAction(decisions, selectedSection.id, actor.userId, storedId);
    return draftForAction(decisions, selectedSection.id, actor.userId);
  }, [actor, constructors, decisions, selectedSection]);

  const readOnlyWorkspace = useMemo(() => {
    if (!actor || activePanel === 'COMMANDER') return activePanel === 'COMMANDER';
    return !canEditArea(actor, activePanel as StaffAreaId);
  }, [activePanel, actor]);

  const openConstructor = useCallback(
    (section: DecisionSection, fromServer?: AssembledDecision) => {
      if (!projection) return;
      setOpenConstructorSectionId(section.id);
      setSelectedSectionId(section.id);
      setPanel(section.area);
      setConstructors(prev => {
        if (fromServer) {
          return {
            ...prev,
            [section.id]: stateFromDecision(fromServer, section, projection.clock, 'SERVER_DRAFT'),
          };
        }
        if (prev[section.id]) return prev;
        return {
          ...prev,
          [section.id]: initialConstructor({
            draftId: deps.newDraftId(),
            section,
            clock: projection.clock,
          }),
        };
      });
    },
    [deps, projection, setPanel],
  );

  const applyTypical = useCallback(
    async (section: DecisionSection, index: number) => {
      if (!projection || !actor || readOnlyWorkspace) return;
      const variants = typicalVariants({
        section,
        actionTypes: ACTION_TYPES,
        areaUnits: unitsForArea(projection.ownUnits, section.area, projection.decisions),
        clock: projection.clock,
        newDraftId: deps.newDraftId,
      });
      const chosen = variants[index];
      if (!chosen) return;
      setConstructors(prev => ({ ...prev, [section.id]: chosen.state }));
      setOpenConstructorSectionId(section.id);
      const cmd = toAssembleCommand(chosen.state, {
        sideId: projection.sideId,
        actor: { userId: actor.userId, role: actor.role },
        clock: projection.clock,
      });
      if (cmd && saverRef.current) {
        saverRef.current.schedule(section.id, cmd);
        await saverRef.current.flush(section.id);
      }
    },
    [actor, deps.newDraftId, projection, readOnlyWorkspace],
  );

  const prepareSuggested = useCallback(
    async (section: DecisionSection, state: ConstructorState) => {
      if (!projection || !actor || !canEditArea(actor, section.area)) return;
      const ownDraftId = constructorsRef.current[section.id]?.draftId;
      if (ownDraftId) state = { ...state, draftId: ownDraftId };
      const existing = projection.decisions.find(item => item.id === state.draftId);
      if (existing && existing.status !== 'DRAFT') state = { ...state, draftId: deps.newDraftId() };
      setConstructors(prev => ({ ...prev, [section.id]: state }));
      setSelectedSectionId(section.id);
      const cmd = toAssembleCommand(state, {
        sideId: projection.sideId,
        actor: { userId: actor.userId, role: actor.role },
        clock: projection.clock,
      });
      if (cmd && saverRef.current) {
        saverRef.current.schedule(section.id, cmd);
        await saverRef.current.flush(section.id);
      }
    },
    [actor, deps.newDraftId, projection],
  );

  const openWithState = useCallback(
    (section: DecisionSection, state: ConstructorState) => {
      setConstructors(prev => ({
        ...prev,
        [section.id]: constructorReducer(state, { type: 'goto', step: 'TARGET' }, ACTION_TYPES),
      }));
      openConstructor(section);
    },
    [openConstructor],
  );

  const verdictFor = useCallback(
    (section: DecisionSection, decision: AssembledDecision) => {
      if (!projection || !actor) return null;
      return buildDraftView({ projection, actor, section, decision, stored: constructors[section.id] }).verdict;
    },
    [actor, constructors, projection],
  );

  const suggestions = useMemo(
    () =>
      projection && actor
        ? suggestedDecisions({
          projection,
          actor,
          actionTypes: ACTION_TYPES,
          newDraftId: deps.newDraftId,
          poolFor: resource => poolFromProjection(projection, resource),
        })
        : [],
    // Набор предложений пересобирается по секциям и силам, а не по каждому кадру часов.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [actor, projection?.sections, projection?.ownUnits.length, projection?.contacts.length],
  );

  const selectSection = useCallback(
    (sectionId: string) => {
      const section = sections.find(item => item.id === sectionId);
      if (!section) return;
      setSelectedSectionId(sectionId);
      setActivePanel(section.area);
      if (!focusEcho.current) {
        deps.bus.send({ type: 'focusArea', area: section.area });
      }
    },
    [deps.bus, sections],
  );

  const openCopiedDraft = useCallback(
    (cmd: Extract<DecisionCommand, { type: 'assemble' }>) => {
      if (!projection || !cmd.draft.id) return;
      const section = projection.sections.find(item => item.id === cmd.draft.sectionId);
      if (!section) return;
      const draftId = cmd.draft.id;
      const decision: AssembledDecision = {
        ...cmd.draft,
        id: draftId,
        status: 'DRAFT',
        forecast: null,
        feasibility: [],
        conflictsWith: [],
        acceptedBy: null,
      };
      openConstructor(section);
      setConstructors(prev => ({
        ...prev,
        [section.id]: stateFromDecision(decision, section, projection.clock, 'COPY', draftId),
      }));
    },
    [openConstructor, projection],
  );

  const acceptCurrent = useCallback(() => {
    if (!projection || !actor || !selectedSection || readOnlyWorkspace) return;
    if (deps.connection === 'RECONNECTING') return;
    const storedId = constructors[selectedSection.id]?.draftId;
    if (
      storedId
      && !decisions.some(
        item => item.id === storedId && (item.status === 'DRAFT' || item.status === 'PROPOSED'),
      )
    ) {
      void flushDraft(selectedSection.id);
      return;
    }
    if (!activeDraft) return;
    const view = buildDraftView({
      projection,
      actor,
      section: selectedSection,
      decision: activeDraft,
      stored: constructors[selectedSection.id],
    });
    if (!view.verdict.canAccept) return;
    if (actor.role === 'COMMANDER' && activeDraft.status === 'PROPOSED') {
      const sectionId = selectedSection.id;
      const chosen = activeDraft;
      const siblings = decisions;
      void (async () => {
        if (deps.connection === 'RECONNECTING') return;
        const ok = await flushDraft(sectionId);
        if (!ok) return;
        await sendCommands(acceptVariantCommands(chosen, siblings));
      })();
      return;
    }
    void flushAndSend(selectedSection.id, { type: 'accept', decisionId: activeDraft.id });
  }, [
    activeDraft,
    actor,
    constructors,
    decisions,
    deps.connection,
    flushAndSend,
    flushDraft,
    projection,
    readOnlyWorkspace,
    selectedSection,
    sendCommands,
  ]);

  const runShortcut = useCallback(
    (shortcut: ReturnType<typeof resolveShortcut>) => {
      if (!shortcut || !projection || !actor) return;
      const panel = panelFromShortcut(shortcut);
      if (panel) {
        setPanel(panel);
        return;
      }
      if (shortcut === 'nextSection' || shortcut === 'prevSection') {
        const ordered = visibleSections;
        const current = selectedSection ?? ordered[0];
        if (!current) return;
        const index = ordered.findIndex(item => item.id === current.id);
        const next = shortcut === 'nextSection' ? ordered[index + 1] : ordered[index - 1];
        if (next) selectSection(next.id);
        return;
      }
      if (shortcut === 'openConstructor') {
        if (selectedSection && !readOnlyWorkspace) openConstructor(selectedSection);
        return;
      }
      if (shortcut === 'closeConstructor') {
        setOpenConstructorSectionId(null);
        setMenu(null);
        return;
      }
      if (readOnlyWorkspace) return;
      if (shortcut === 'accept') {
        acceptCurrent();
        return;
      }
      if (!selectedSection || !activeDraft) return;

      const view = buildDraftView({
        projection,
        actor,
        section: selectedSection,
        decision: activeDraft,
        stored: constructors[selectedSection.id],
      });

      if (shortcut === 'propose') {
        if (!view.verdict.mustPropose || deps.connection === 'RECONNECTING') return;
        setMenu({ kind: 'propose', sectionId: selectedSection.id });
        return;
      }
      if (shortcut === 'reject' && actor.role === 'COMMANDER') {
        setMenu({ kind: 'reject', decisionId: activeDraft.id });
      }
      if (shortcut === 'edit' && actor.role === 'COMMANDER' && activeDraft.status === 'PROPOSED') {
        const cmd = copyForEditCommand(activeDraft, deps.newDraftId(), actor, projection.clock.now);
        openCopiedDraft(cmd);
      }
    },
    [
      acceptCurrent,
      activeDraft,
      actor,
      constructors,
      deps.connection,
      deps.newDraftId,
      openConstructor,
      openCopiedDraft,
      projection,
      readOnlyWorkspace,
      selectSection,
      selectedSection,
      setPanel,
      visibleSections,
    ],
  );

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const shortcut = resolveShortcut(event);
      if (!shortcut) return;
      event.preventDefault();
      runShortcut(shortcut);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [runShortcut]);

  const compareColumnsData = useMemo(
    () => compareColumns(compareIds, decisions, ACTION_TYPES, sections),
    [compareIds, decisions, sections],
  );

  const indicatorTitles = useMemo(
    () => Object.fromEntries(COMMAND_INDICATORS.map(item => [item.id, item.title])),
    [],
  );

  const resourcePoolFor = useCallback(
    (resource: NonNullable<(typeof ACTION_TYPES)[number]['resource']>) => {
      if (!projection) return null;
      return poolFromProjection(projection, resource);
    },
    [projection],
  );

  const proposeSubmit = useCallback(
    async (reasons: readonly import('@def-ops/kshvi/command').EscalationReason[]) => {
      if (!selectedSection || !activeDraft) return;
      const ok = await flushAndSend(
        selectedSection.id,
        proposeCommand(activeDraft.id, reasons),
      );
      if (ok) setMenu(null);
    },
    [activeDraft, flushAndSend, selectedSection],
  );

  const nearestDeadline = useMemo(() => {
    if (!projection) return null;
    let best: number | null = null;
    for (const section of sections) {
      if (section.status !== 'OPEN' || !section.deadlineAt) continue;
      const ms = Date.parse(section.deadlineAt) - Date.parse(projection.clock.now);
      if (best === null || ms < best) best = ms;
    }
    return best;
  }, [projection, sections]);

  const draftView = useMemo(() => {
    if (!projection || !actor || !selectedSection || !activeDraft) return null;
    return buildDraftView({
      projection,
      actor,
      section: selectedSection,
      decision: activeDraft,
      stored: constructors[selectedSection.id],
    });
  }, [activeDraft, actor, constructors, projection, selectedSection]);

  return {
    activePanel,
    setPanel,
    summaries,
    commanderWaiting,
    conflictCount: conflictList.length,
    wallSections,
    visibleSections,
    selectedSection,
    selectSection,
    openConstructorSectionId,
    closeConstructor: () => setOpenConstructorSectionId(null),
    openConstructor,
    applyTypical,
    prepareSuggested,
    openWithState,
    verdictFor,
    suggestions,
    constructors,
    dispatchConstructor,
    readOnlyWorkspace,
    flashSectionIds,
    incompleteDrafts,
    compareIds,
    setCompareIds,
    compareColumnsData,
    menu,
    setMenu,
    commandError,
    saveBySection,
    activeDraft,
    conflictList,
    sectionTitles,
    indicatorTitles,
    resourcePoolFor,
    sendCommands,
    flushAndSend,
    proposeSubmit,
    picker: pickerRef.current,
    retrySave: (sectionId: string) => void saverRef.current?.retry(sectionId),
    variantsOfSection,
    forcedReasons,
    suggestedReasons,
    acceptVerdict,
    acceptCurrent,
    openCopiedDraft,
    draftView,
    actor,
    projection: projection!,
    nearestDeadline,
    connection: deps.connection,
    receivedAt: null as number | null,
  };
}