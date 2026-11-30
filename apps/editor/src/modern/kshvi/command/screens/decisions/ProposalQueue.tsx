import {
  STAFF_AREA_LABELS,
  type ActionType,
  type AreaBounds,
  type AssembledDecision,
  type DecisionSection,
  type OperationClock,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import { useMemo, useState, type JSX } from 'react';
import './decisions.css';
import { BoundsEditor } from './BoundsEditor';
import { RejectMenu } from './RejectMenu';
import { Badge } from './controls';
import type { ScreenActor } from './model/decision-actions';
import { ESCALATION_REASON_LABELS, FEASIBILITY_LABELS } from './model/labels';
import { sortSections } from './model/section-model';

type QueueMenu =
  | Readonly<{ kind: 'reject'; decisionId: string }>
  | Readonly<{ kind: 'return'; decisionId: string; bounds: AreaBounds }>
  | null;

function sectionArea(sectionId: string, sections: readonly DecisionSection[]): StaffAreaId | null {
  return sections.find(item => item.id === sectionId)?.area ?? null;
}

function shortForecast(decision: AssembledDecision): string {
  const forecast = decision.forecast;
  if (!forecast) return 'прогноз неизвестен';
  return `${Math.round(forecast.successProbability * 100)} % · ${forecast.lossesPersonnel} чел.`;
}

export function ProposalQueue(props: {
  proposals: readonly AssembledDecision[];
  sections: readonly DecisionSection[];
  clock: OperationClock;
  actor: ScreenActor;
  actionTypes: readonly ActionType[];
  areaBounds: readonly AreaBounds[];
  onAccept(id: string): void;
  onEdit(id: string): void;
  onReject(reason: import('@def-ops/kshvi/command').RejectReason, id: string): void;
  onReturn(bounds: AreaBounds, id: string): void;
}): JSX.Element {
  const [menu, setMenu] = useState<QueueMenu>(null);

  const ordered = useMemo(() => {
    const rank = new Map(sortSections(props.sections, props.clock).map((section, index) => [section.id, index]));
    return [...props.proposals].sort((a, b) => {
      const ra = rank.get(a.sectionId) ?? 999;
      const rb = rank.get(b.sectionId) ?? 999;
      if (ra !== rb) return ra - rb;
      return a.id.localeCompare(b.id);
    });
  }, [props.proposals, props.sections, props.clock]);

  const boundsForDecision = (decision: AssembledDecision): AreaBounds => {
    const area = sectionArea(decision.sectionId, props.sections);
    if (!area) {
      return props.areaBounds[0] ?? {
        sideId: decision.sideId,
        area: 'FIRES',
        maxUnitShare: 0.5,
        maxResourceShare: 0.5,
        allowedActionTypeIds: [],
        maxHorizonMinutes: 360,
      };
    }
    return (
      props.areaBounds.find(item => item.area === area && item.sideId === decision.sideId)
      ?? {
        sideId: decision.sideId,
        area,
        maxUnitShare: 0.5,
        maxResourceShare: 0.5,
        allowedActionTypeIds: props.actionTypes.filter(t => t.area === area).map(t => t.id),
        maxHorizonMinutes: 360,
      }
    );
  };

  return (
    <section className="kshvi-command-decisions kshvi-dec-queue" data-testid="proposal-queue">
      <h3>Ждут командующего</h3>
      {ordered.length === 0 ? (
        <p className="kshvi-dec-muted">Нет предложений</p>
      ) : (
        <ul className="kshvi-dec-queue-list">
          {ordered.map(decision => {
            const area = sectionArea(decision.sectionId, props.sections);
            const areaLabel = area ? STAFF_AREA_LABELS[area] : '—';
            const isMenuForRow = menu?.decisionId === decision.id;

            return (
              <li key={decision.id} className="kshvi-dec-queue-item" data-testid={`proposal-${decision.id}`}>
                <QueueRowHeader areaLabel={areaLabel} decision={decision} />
                <p className="kshvi-dec-queue-forecast">{shortForecast(decision)}</p>
                {decision.feasibility.length > 0 && (
                  <ul className="kshvi-dec-feasibility">
                    {decision.feasibility.map(issue => (
                      <li key={`${decision.id}-${issue.code}`}>{FEASIBILITY_LABELS[issue.code]}</li>
                    ))}
                  </ul>
                )}
                {decision.conflictsWith.length > 0 && (
                  <p className="kshvi-dec-section-warn">
                    Столкновений: {decision.conflictsWith.length}
                  </p>
                )}
                {props.actor.role === 'COMMANDER' && !isMenuForRow && (
                  <div className="kshvi-dec-menu-actions">
                    <button type="button" className="kshvi-dec-primary" onClick={() => props.onAccept(decision.id)}>
                      Принять
                    </button>
                    <button type="button" className="kshvi-dec-chip" onClick={() => props.onEdit(decision.id)}>
                      Изменить
                    </button>
                    <button
                      type="button"
                      className="kshvi-dec-chip"
                      onClick={() => setMenu({ kind: 'reject', decisionId: decision.id })}
                    >
                      Отклонить
                    </button>
                    <button
                      type="button"
                      className="kshvi-dec-chip"
                      onClick={() =>
                        setMenu({
                          kind: 'return',
                          decisionId: decision.id,
                          bounds: boundsForDecision(decision),
                        })
                      }
                    >
                      Вернуть с границами
                    </button>
                  </div>
                )}
                {isMenuForRow && menu?.kind === 'reject' && (
                  <RejectMenu
                    onCancel={() => setMenu(null)}
                    onSubmit={reason => {
                      props.onReject(reason, decision.id);
                      setMenu(null);
                    }}
                  />
                )}
                {isMenuForRow && menu?.kind === 'return' && (
                  <BoundsEditor
                    initial={menu.bounds}
                    actionTypes={props.actionTypes}
                    submitLabel="Вернуть с границами"
                    onCancel={() => setMenu(null)}
                    onSubmit={bounds => {
                      props.onReturn(bounds, decision.id);
                      setMenu(null);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function QueueRowHeader(props: { areaLabel: string; decision: AssembledDecision }) {
  return (
    <div className="kshvi-dec-queue-head">
      <span>{props.areaLabel}</span>
      <span className="kshvi-dec-queue-reasons">
        {props.decision.escalationReasons.map(reason => (
          <Badge key={reason} tone="info">
            {ESCALATION_REASON_LABELS[reason]}
          </Badge>
        ))}
      </span>
    </div>
  );
}