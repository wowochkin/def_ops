import {
  type ActionType,
  type AssembledDecision,
  type DecisionDispatch,
  type DecisionSection,
  type OperationClock,
} from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { Quantity } from '../../Quantity';
import './decisions.css';
import { DECISION_STATUS_LABELS, SECTION_STATUS_LABELS } from './model/labels';
import { formatCountdown, formatSituationDeadline, sectionCountdown } from './model/section-model';
import type { TypicalVariant } from './model/variants';
import { variantsOfSection } from './model/variants';

export type SectionDetailProps = Readonly<{
  section: DecisionSection;
  decisions: readonly AssembledDecision[];
  actionTypes: readonly ActionType[];
  clock: OperationClock;
  readOnly: boolean;
  notice: string | null;
  constructorOpen?: boolean;
  onOpenConstructor(): void;
  onTypical(i: number): void;
  typical: readonly TypicalVariant[];
}>;

function actionTitle(actionTypes: readonly ActionType[], actionTypeId: string): string {
  return actionTypes.find(item => item.id === actionTypeId)?.title ?? 'неизвестно';
}

function deliveryLine(dispatch: DecisionDispatch | null | undefined): string | null {
  if (!dispatch) return null;
  if (dispatch.deliveredAt !== null) {
    return `Доведено: ${dispatch.deliveredUnitIds.length}`;
  }
  const d = new Date(dispatch.deliverAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Доведение к ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function SectionDetail(props: SectionDetailProps): JSX.Element {
  const countdown = sectionCountdown(props.section, props.clock);
  const variants = variantsOfSection(props.section, props.decisions);
  const active =
    props.section.activeDecisionId !== null
      ? props.decisions.find(item => item.id === props.section.activeDecisionId)
      : undefined;
  const isDead = props.section.status === 'DEAD';
  const canAssemble = !isDead && !props.readOnly;

  return (
    <article className="kshvi-command-decisions kshvi-dec-detail">
      <h2>{props.section.title}</h2>
      <p>{SECTION_STATUS_LABELS[props.section.status]}</p>
      {props.notice && <p className="kshvi-dec-muted">{props.notice}</p>}

      {props.section.situation.length > 0 && (
        <div className="kshvi-dec-detail-block">
          <h3>Обстановка</h3>
          <ul>
            {props.section.situation.map((fact, index) => (
              <li key={`${fact.label}-${index}`}>
                {fact.label}:{' '}
                {fact.value === null ? (
                  <Quantity value={null} unit={fact.unit ?? 'ед.'} />
                ) : typeof fact.value === 'string' ? (
                  formatSituationDeadline(fact.value)
                ) : fact.unit ? (
                  <Quantity value={fact.value} unit={fact.unit} />
                ) : (
                  String(fact.value)
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="kshvi-dec-detail-block kshvi-dec-section-meta">
        {countdown.deadlineMs !== null && <span>срок {formatCountdown(countdown.deadlineMs)}</span>}
        {countdown.irreversibleMs !== null && (
          <span>необратимо {formatCountdown(countdown.irreversibleMs)}</span>
        )}
        {countdown.beforeCheckpoint && (
          <span className="kshvi-dec-section-warn">Срок короче контрольной точки</span>
        )}
      </div>

      {active && (
        <div className="kshvi-dec-detail-block">
          <h3>Действующее решение</h3>
          <p>
            {actionTitle(props.actionTypes, active.actionTypeId)} — {DECISION_STATUS_LABELS[active.status]}
          </p>
        </div>
      )}

      {variants.length > 0 && (
        <div className="kshvi-dec-detail-block">
          <h3>Варианты</h3>
          {variants.map(decision => {
            const delivery = deliveryLine(decision.dispatch);
            return (
              <div key={decision.id} className="kshvi-dec-variant">
                <p>
                  {actionTitle(props.actionTypes, decision.actionTypeId)} — {DECISION_STATUS_LABELS[decision.status]}
                </p>
                {delivery && <p className="kshvi-dec-muted">{delivery}</p>}
              </div>
            );
          })}
        </div>
      )}

      {isDead && <p className="kshvi-dec-muted">Секция погасла: решать уже нечего</p>}
      {!isDead && props.readOnly && (
        <p className="kshvi-dec-muted">Только просмотр: область ведёт другой офицер</p>
      )}

      {canAssemble && !props.constructorOpen && (
        <button type="button" className="kshvi-dec-primary" onClick={props.onOpenConstructor}>
          Собрать решение
        </button>
      )}

      {canAssemble && !props.constructorOpen && props.typical.length > 0 && (
        <div className="kshvi-dec-typical">
          {props.typical.map((item, index) => (
            <button key={`${item.label}-${index}`} type="button" onClick={() => props.onTypical(index)}>
              Готовый вариант: {item.label}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}