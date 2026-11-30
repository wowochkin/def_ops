import {
  ACTION_TYPES,
  type SideProjection,
} from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import type { KshviClient } from '../../kshvi-api';
import type { CommandBus } from '../command-bus';
import type { ProjectionLink } from '../room-types';
import { formatCommandClock } from './screen-common';
import { AreaStrip } from './decisions/AreaStrip';
import { CommanderPanel } from './decisions/CommanderPanel';
import { CompareTray } from './decisions/CompareTray';
import { ConflictList } from './decisions/ConflictList';
import { Constructor } from './decisions/Constructor';
import {
  type DecisionsScreenDeps,
  useDecisionsScreenDeps,
} from './decisions/decisions-adapter';
import './decisions/decisions.css';
import { ForecastPanel } from './decisions/ForecastPanel';
import { ProposeMenu } from './decisions/ProposeMenu';
import { RejectMenu } from './decisions/RejectMenu';
import { SectionDetail } from './decisions/SectionDetail';
import { SectionList } from './decisions/SectionList';
import { reviewBoundsIssues } from './decisions/steps/ReviewStep';
import { unitsForArea } from './decisions/model/availability';
import { stateFromDecision } from './decisions/model/constructor-state';
import { rejectCommand } from './decisions/model/decision-actions';
import { formatCountdown } from './decisions/model/section-model';
import { toggleCompare, typicalVariants } from './decisions/model/variants';
import { useDecisionsScreen } from './decisions/useDecisionsScreen';

export function DecisionsScreen(props: Readonly<{
  sessionId: string;
  sideId: string;
  exerciseId: string;
  client: KshviClient;
  bus: CommandBus;
  projection: SideProjection;
  link: ProjectionLink;
  receivedAt: number | null;
}>): JSX.Element {
  const deps = useDecisionsScreenDeps({
    sessionId: props.sessionId,
    sideId: props.sideId,
    exerciseId: props.exerciseId,
    client: props.client,
    bus: props.bus,
    projection: props.projection,
    link: props.link,
  });
  return <DecisionsScreenView deps={deps} receivedAt={props.receivedAt} />;
}

export function DecisionsScreenView(props: Readonly<{
  deps: DecisionsScreenDeps;
  receivedAt?: number | null;
}>): JSX.Element {
  const screen = useDecisionsScreen(props.deps);
  const projection = screen.projection;
  const actor = screen.actor;

  if (!projection || !actor) {
    return (
      <section className="kshvi-command-decisions kshvi-dec-screen" data-testid="command-screen-3">
        <p>Подключение к операции…</p>
      </section>
    );
  }

  const selected = screen.selectedSection;
  const constructorState =
    selected
      ? screen.constructors[selected.id]
        ?? (screen.activeDraft && selected.id === screen.activeDraft.sectionId
          ? stateFromDecision(screen.activeDraft, selected, projection.clock, 'SERVER_DRAFT')
          : undefined)
      : undefined;
  const saveSlot = selected ? screen.saveBySection[selected.id] : undefined;
  const actionType = constructorState?.actionTypeId
    ? ACTION_TYPES.find(item => item.id === constructorState.actionTypeId) ?? null
    : null;
  const bounds =
    selected
      ? projection.areaBounds.find(
          item => item.sideId === projection.sideId && item.area === selected.area,
        ) ?? null
      : null;
  const areaUnits = selected ? unitsForArea(projection.ownUnits, selected.area) : [];

  const boundsIssues = constructorState
    ? reviewBoundsIssues({
        bounds,
        actionType,
        state: constructorState,
        areaUnits,
        resourcePool:
          actionType?.resource !== null && actionType?.resource !== undefined
            ? screen.resourcePoolFor(actionType.resource)
            : null,
        clock: projection.clock,
      })
    : [];

  const verdict = selected && screen.activeDraft
    ? screen.acceptVerdict({
        actor,
        decision: screen.activeDraft,
        section: selected,
        boundsIssues,
      })
    : null;

  const selectedStrength = constructorState
    ? areaUnits
        .filter(unit => constructorState.unitIds.includes(unit.id))
        .reduce((sum, unit) => sum + unit.personnel.strength, 0)
    : 0;

  const suggest = selected && screen.activeDraft
    ? screen.suggestedReasons({
        decision: screen.activeDraft,
        section: selected,
        clock: projection.clock,
        boundsIssues,
        selectedStrength,
      })
    : [];
  const forced = screen.activeDraft ? screen.forcedReasons(screen.activeDraft, boundsIssues) : [];

  const proposals = projection.decisions.filter(item => item.status === 'PROPOSED');
  const showConstructor = Boolean(
    selected && screen.openConstructorSectionId === selected.id && constructorState,
  );

  const continueDraft = (sectionId: string) => {
    const section = projection.sections.find(item => item.id === sectionId);
    const draft = projection.decisions.find(
      item => item.sectionId === sectionId && item.status === 'DRAFT',
    );
    if (section && draft) screen.openConstructor(section, draft);
  };

  const reconnectLabel = (() => {
    if (props.deps.connection !== 'RECONNECTING') return null;
    const stamp = props.receivedAt ?? Date.now();
    const d = new Date(stamp);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `Нет связи с сервером: показано состояние на ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  return (
    <section
      className="kshvi-command-decisions kshvi-dec-screen"
      data-testid="command-screen-3"
      data-focused-area={screen.activePanel}
    >
      <header className="kshvi-dec-header">
        <p>{formatCommandClock(projection)}</p>
        <p>
          Ближайший срок:{' '}
          {screen.nearestDeadline === null ? 'срока нет' : formatCountdown(screen.nearestDeadline)}
        </p>
        <p>Ждут командующего: {screen.commanderWaiting}</p>
        <p>Столкновений: {screen.conflictCount}</p>
        {reconnectLabel && <p className="kshvi-dec-section-warn">{reconnectLabel}</p>}
      </header>

      {screen.commandError && (
        <p className="kshvi-dec-section-warn" role="alert">
          {screen.commandError}
        </p>
      )}

      <AreaStrip
        summaries={screen.summaries}
        commanderWaiting={screen.commanderWaiting}
        active={screen.activePanel === 'COMMANDER' ? 'COMMANDER' : screen.activePanel}
        ownAreas={actor.ownAreas}
        role={actor.role}
        onSelect={screen.setPanel}
      />

      <div className="kshvi-dec-screen-body">
        <aside className="kshvi-dec-screen-sidebar">
          <SectionList
            sections={screen.wallSections}
            clock={projection.clock}
            selectedId={selected?.id ?? null}
            flashIds={screen.flashSectionIds}
            incompleteDrafts={screen.incompleteDrafts}
            onContinueDraft={continueDraft}
            onSelect={sectionId => {
              screen.selectSection(sectionId);
              const section = projection.sections.find(item => item.id === sectionId);
              if (section && screen.incompleteDrafts[sectionId]) {
                continueDraft(sectionId);
              }
            }}
          />
        </aside>

        <main className="kshvi-dec-screen-workspace">
          {screen.activePanel === 'COMMANDER' ? (
            <CommanderPanel
              actor={actor}
              proposals={proposals}
              decisions={projection.decisions}
              sections={projection.sections}
              clock={projection.clock}
              actionTypes={ACTION_TYPES}
              areaBounds={projection.areaBounds}
              pairs={screen.conflictList}
              sectionTitles={screen.sectionTitles}
              newDraftId={props.deps.newDraftId}
              onCommands={commands => void screen.sendCommands(commands)}
              onOpenDraft={cmd => {
                const section = projection.sections.find(item => item.id === cmd.draft.sectionId);
                if (!section) return;
                screen.setPanel(section.area);
                screen.openConstructor(section);
                screen.dispatchConstructor(section.id, { type: 'chooseAction', actionType: ACTION_TYPES.find(t => t.id === cmd.draft.actionTypeId)! });
              }}
              onPropose={id => screen.setCompareIds([id])}
            />
          ) : (
            <>
              {selected && (
                <>
                  <SectionDetail
                    section={selected}
                    decisions={projection.decisions}
                    actionTypes={ACTION_TYPES}
                    clock={projection.clock}
                    readOnly={screen.readOnlyWorkspace}
                    notice={null}
                    onOpenConstructor={() => screen.openConstructor(selected)}
                    onTypical={index => void screen.applyTypical(selected, index)}
                    typical={typicalVariants({
                      section: selected,
                      actionTypes: ACTION_TYPES,
                      areaUnits,
                      clock: projection.clock,
                      newDraftId: props.deps.newDraftId,
                    })}
                  />

                  {showConstructor && constructorState && (
                    <Constructor
                      state={constructorState}
                      dispatch={action => screen.dispatchConstructor(selected.id, action)}
                      section={selected}
                      actionTypes={ACTION_TYPES.filter(item => item.area === selected.area)}
                      areaUnits={areaUnits}
                      resourcePool={screen.resourcePoolFor}
                      projection={projection}
                      bounds={bounds}
                      actor={actor}
                      picker={screen.picker!}
                      saveState={saveSlot?.state ?? 'IDLE'}
                      saveError={saveSlot?.error ?? null}
                      onRetrySave={() => void screen.retrySave(selected.id)}
                      onClose={() => screen.closeConstructor()}
                    />
                  )}

                  <ForecastPanel
                    decision={screen.activeDraft}
                    actionType={actionType}
                    indicatorTitles={screen.indicatorTitles}
                    sectionTitles={screen.sectionTitles}
                    saveState={saveSlot?.state ?? 'IDLE'}
                    onHighlight={() => {}}
                  />

                  <CompareTray
                    columns={screen.compareColumnsData}
                    selected={screen.compareIds}
                    candidates={screen.variantsOfSection(selected, projection.decisions)}
                    titles={screen.sectionTitles}
                    onToggle={id => screen.setCompareIds(toggleCompare(screen.compareIds, id))}
                    onHighlight={() => {}}
                    onOpen={id => {
                      const decision = projection.decisions.find(item => item.id === id);
                      if (decision) continueDraft(decision.sectionId);
                    }}
                  />

                  <ConflictList
                    pairs={screen.conflictList}
                    actor={actor}
                    sections={projection.sections}
                    titles={screen.sectionTitles}
                    onCommands={commands => void screen.sendCommands(commands)}
                    onPropose={id => screen.setMenu({ kind: 'propose', sectionId: selected.id })}
                  />

                  {verdict && !screen.readOnlyWorkspace && screen.activeDraft && (
                    <div className="kshvi-dec-actions">
                      {verdict.canAccept && (
                        <button
                          type="button"
                          className="kshvi-dec-primary"
                          aria-keyshortcuts="Alt+A"
                          onClick={() =>
                            void screen.flushAndSend(selected.id, {
                              type: 'accept',
                              decisionId: screen.activeDraft!.id,
                            })
                          }
                        >
                          Принять (Alt+A)
                        </button>
                      )}
                      {(verdict.mustPropose || (verdict.canAccept && screen.commandError)) && (
                        <button
                          type="button"
                          className="kshvi-dec-primary"
                          aria-keyshortcuts="Alt+P"
                          onClick={() => screen.setMenu({ kind: 'propose', sectionId: selected.id })}
                        >
                          Передать командующему (Alt+P)
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </main>
      </div>

      {screen.menu?.kind === 'propose' && screen.activeDraft && (
        <ProposeMenu
          suggested={suggest}
          forced={forced}
          onSubmit={reasons => void screen.proposeSubmit(reasons)}
          onCancel={() => screen.setMenu(null)}
        />
      )}
      {screen.menu?.kind === 'reject' && (
        <RejectMenu
          onSubmit={reason => {
            void screen.sendCommands([rejectCommand(screen.menu!.decisionId, reason)]);
            screen.setMenu(null);
          }}
          onCancel={() => screen.setMenu(null)}
        />
      )}
    </section>
  );
}