import {
  ACTION_TYPES,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { useEffect, useMemo, useState, type JSX } from 'react';
import type { KshviClient } from '../../kshvi-api';
import type { CommandBus } from '../command-bus';
import type { ProjectionLink } from '../room-types';
import { Quantity } from '../Quantity';
import { formatCommandClock } from './screen-common';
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
import { askDecisionModel } from './decisions/ai-chat';
import { aiDecisionCatalog } from './decisions/model/ai-decisions';
import { useAiDecisions, type AiAsk } from './decisions/model/useAiDecisions';
import { SuggestedPanel } from './decisions/SuggestedPanel';
import { unitsForArea } from './decisions/model/availability';
import { stateFromDecision } from './decisions/model/constructor-state';
import { canEditArea, rejectCommand } from './decisions/model/decision-actions';
import { formatCountdown } from './decisions/model/section-model';
import { toggleCompare, typicalVariants } from './decisions/model/variants';
import { draftForAction, useDecisionsScreen } from './decisions/useDecisionsScreen';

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
  return <DecisionsScreenView deps={deps} receivedAt={props.receivedAt} askModel={askDecisionModel} mapContext={{ client: props.client, exerciseId: props.exerciseId }} />;
}

export function DecisionsScreenView(props: Readonly<{
  deps: DecisionsScreenDeps;
  receivedAt?: number | null;
  askModel?: AiAsk | null;
  /** Клиент и упражнение для фрагмента карты в предлагаемых решениях; без них — схема. */
  mapContext?: Readonly<{ client: KshviClient; exerciseId: string }>;
}>): JSX.Element {
  const screen = useDecisionsScreen(props.deps);
  const [mode, setMode] = useState<'SUGGESTED' | 'FULL'>('SUGGESTED');
  const catalog = useMemo(() => aiDecisionCatalog(screen.suggestions), [screen.suggestions]);
  const ai = useAiDecisions({
    enabled: mode === 'SUGGESTED' && screen.activePanel !== 'COMMANDER',
    catalog,
    ask: props.askModel ?? null,
  });
  useEffect(() => {
    if (screen.openConstructorSectionId) setMode('FULL');
  }, [screen.openConstructorSectionId]);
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
  const areaUnits = selected ? unitsForArea(projection.ownUnits, selected.area, projection.decisions) : [];

  const menu = screen.menu;
  const verdict = screen.draftView?.verdict ?? null;
  const suggest = screen.draftView?.suggested ?? [];
  const forced = screen.draftView?.forced ?? [];

  const proposals = projection.decisions.filter(item => item.status === 'PROPOSED');
  const showConstructor = Boolean(
    selected && screen.openConstructorSectionId === selected.id && constructorState,
  );

  const continueDraft = (sectionId: string, decisionId?: string) => {
    const section = projection.sections.find(item => item.id === sectionId);
    if (!section || !actor) return;
    const draft = draftForAction(projection.decisions, sectionId, actor.userId, decisionId);
    if (draft) screen.openConstructor(section, draft);
  };

  const actionsBlock = verdict && !screen.readOnlyWorkspace && screen.activeDraft && selected ? (
                    <div className="kshvi-dec-actions" data-testid="decision-actions">
                      {verdict.canAccept && (
                        <button
                          type="button"
                          className="kshvi-dec-primary kshvi-dec-accept"
                          aria-keyshortcuts="Alt+A"
                          title="Alt+A"
                          onClick={() => screen.acceptCurrent()}
                        >
                          Принять решение
                        </button>
                      )}
                      {(verdict.mustPropose || (verdict.canAccept && screen.commandError)) && (
                        <button
                          type="button"
                          className="kshvi-dec-primary"
                          aria-keyshortcuts="Alt+P"
                          title="Alt+P"
                          onClick={() => screen.setMenu({ kind: 'propose', sectionId: selected.id })}
                        >
                          Передать на решение командующему
                        </button>
                      )}
                      {!verdict.canAccept && !verdict.mustPropose && verdict.blockers.length > 0 && (
                        <p className="kshvi-dec-section-warn">
                          Принять пока нельзя: {verdict.blockers.join('; ')}
                        </p>
                      )}
                      {verdict.warnings.length > 0 && (
                        <p className="kshvi-dec-muted">Учтите: {verdict.warnings.join('; ')}</p>
                      )}
                    </div>
                  ) : null;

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
        <div className="kshvi-dec-mode-tabs" role="tablist" aria-label="Режим работы">
          <button type="button" role="tab" aria-selected={mode === 'SUGGESTED'} onClick={() => setMode('SUGGESTED')}>
            Предлагаемые решения
          </button>
          <button type="button" role="tab" aria-selected={mode === 'FULL'} onClick={() => setMode('FULL')}>
            Полное управление
          </button>
        </div>
        <p>
          Ближайший срок:{' '}
          {screen.nearestDeadline === null ? 'срока нет' : formatCountdown(screen.nearestDeadline)}
        </p>
        {screen.conflictCount > 0 && (
          <p className="kshvi-dec-section-warn">
            Столкновений: <Quantity value={screen.conflictCount} unit="ед." />
          </p>
        )}
        {reconnectLabel && <p className="kshvi-dec-section-warn">{reconnectLabel}</p>}
        <button
          type="button"
          className="kshvi-dec-chip kshvi-dec-header-commander"
          aria-pressed={screen.activePanel === 'COMMANDER'}
          onClick={() =>
            screen.setPanel(
              screen.activePanel === 'COMMANDER' ? (selected?.area ?? 'DIRECTIONS') : 'COMMANDER',
            )
          }
        >
          Очередь командующего: <Quantity value={screen.commanderWaiting} unit="ед." />
        </button>
      </header>

      {screen.commandError && (
        <p className="kshvi-dec-section-warn" role="alert">
          {screen.commandError}
        </p>
      )}

      <div className={mode === 'SUGGESTED' && screen.activePanel !== 'COMMANDER' ? 'kshvi-dec-screen-body is-suggested' : 'kshvi-dec-screen-body'}>
        <aside className="kshvi-dec-screen-sidebar" aria-label="Что решать" hidden={mode === 'SUGGESTED' && screen.activePanel !== 'COMMANDER'}>
          <h2 className="kshvi-dec-column-title">Что решать</h2>
          <SectionList
            sections={screen.wallSections}
            clock={projection.clock}
            selectedId={selected?.id ?? null}
            flashIds={screen.flashSectionIds}
            incompleteDrafts={screen.incompleteDrafts}
            onContinueDraft={continueDraft}
            onSelect={sectionId => {
              setMode('FULL');
              screen.selectSection(sectionId);
              const section = projection.sections.find(item => item.id === sectionId);
              if (!section) return;
              if (screen.incompleteDrafts[sectionId]) {
                continueDraft(sectionId);
              } else if (
                section.status !== 'DEAD'
                && canEditArea(actor, section.area)
                && !draftForAction(projection.decisions, sectionId, actor.userId)
              ) {
                screen.openConstructor(section);
              }
            }}
          />
        </aside>

        <main className="kshvi-dec-screen-workspace">
          {mode === 'SUGGESTED' && screen.activePanel !== 'COMMANDER' ? (
            <SuggestedPanel
              rows={screen.suggestions}
              decisions={projection.decisions}
              constructors={screen.constructors}
              saveBySection={screen.saveBySection}
              nowMs={Date.parse(projection.clock.now)}
              verdictFor={screen.verdictFor}
              ownUnits={projection.ownUnits}
              contacts={projection.contacts}
              ai={{ phase: ai.phase, note: ai.note, picks: ai.picks, onAsk: ai.ask }}
              mapContext={props.mapContext ? { ...props.mapContext, projection } : undefined}
              onPrepare={(section, state) => void screen.prepareSuggested(section, state)}
              onAccept={(section, decision) => {
                screen.selectSection(section.id);
                void screen.flushAndSend(section.id, { type: 'accept', decisionId: decision.id });
              }}
              onPropose={section => {
                screen.selectSection(section.id);
                screen.setMenu({ kind: 'propose', sectionId: section.id });
              }}
              onOpenFull={(section, state) => {
                setMode('FULL');
                if (state) screen.openWithState(section, state);
                else screen.openConstructor(section);
              }}
            />
          ) : screen.activePanel === 'COMMANDER' ? (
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
              onOpenDraft={cmd => screen.openCopiedDraft(cmd)}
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
                    constructorOpen={showConstructor}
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
                      actions={actionsBlock}
                    />
                  )}

                  {!showConstructor && actionsBlock}
                </>
              )}
            </>
          )}
        </main>

        {mode === 'FULL' && screen.activePanel !== 'COMMANDER' && selected && (
          <aside className="kshvi-dec-screen-aside" aria-label="Прогноз и варианты">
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
                  if (decision) continueDraft(decision.sectionId, decision.id);
                }}
              />

              <ConflictList
                pairs={screen.conflictList}
                actor={actor}
                sections={projection.sections}
                titles={screen.sectionTitles}
                onCommands={commands => void screen.sendCommands(commands)}
                onPropose={() => screen.setMenu({ kind: 'propose', sectionId: selected.id })}
              />

          </aside>
        )}
      </div>

      {screen.menu?.kind === 'propose' && screen.activeDraft && (
        <ProposeMenu
          suggested={suggest}
          forced={forced}
          onSubmit={reasons => void screen.proposeSubmit(reasons)}
          onCancel={() => screen.setMenu(null)}
        />
      )}
      {menu?.kind === 'reject' && (
        <RejectMenu
          onSubmit={reason => {
            void screen.sendCommands([rejectCommand(menu.decisionId, reason)]);
            screen.setMenu(null);
          }}
          onCancel={() => screen.setMenu(null)}
        />
      )}
    </section>
  );
}