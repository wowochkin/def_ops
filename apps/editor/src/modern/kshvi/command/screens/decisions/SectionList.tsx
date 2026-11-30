import {
  STAFF_AREA_LABELS,
  type DecisionSection,
  type OperationClock,
} from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import './decisions.css';
import { SECTION_STATUS_LABELS } from './model/labels';
import { formatCountdown, sectionCountdown, sortSections } from './model/section-model';

export type SectionListProps = Readonly<{
  sections: readonly DecisionSection[];
  clock: OperationClock;
  selectedId: string | null;
  flashIds: ReadonlySet<string>;
  incompleteDrafts?: Readonly<Record<string, string>>;
  onContinueDraft?(sectionId: string): void;
  onSelect(id: string): void;
}>;

export function SectionList(props: SectionListProps): JSX.Element {
  const ordered = sortSections(props.sections, props.clock);

  return (
    <div className="kshvi-command-decisions">
      <ul className="kshvi-dec-section-list" role="list">
        {ordered.map(section => {
          const countdown = sectionCountdown(section, props.clock);
          const isDead = section.status === 'DEAD';
          const isSelected = props.selectedId === section.id;
          const isFlashed = props.flashIds.has(section.id);
          return (
            <li key={section.id}>
              <button
                type="button"
                className={
                  isDead ? 'kshvi-dec-section-item kshvi-dec-section-item--dead' : 'kshvi-dec-section-item'
                }
                data-section={section.id}
                data-testid={`section-${section.id}`}
                data-flash={isFlashed ? 'new' : undefined}
                aria-disabled={isDead ? 'true' : undefined}
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => props.onSelect(section.id)}
              >
                <div>{section.title}</div>
                {props.incompleteDrafts?.[section.id] && (
                  <div className="kshvi-dec-section-meta">
                    <span>Недособрано: {props.incompleteDrafts[section.id]}</span>
                    <button
                      type="button"
                      className="kshvi-dec-chip"
                      onClick={event => {
                        event.stopPropagation();
                        props.onContinueDraft?.(section.id);
                      }}
                    >
                      Продолжить
                    </button>
                  </div>
                )}
                <div className="kshvi-dec-section-meta">
                  <span>{STAFF_AREA_LABELS[section.area]}</span>
                  <span>{SECTION_STATUS_LABELS[section.status]}</span>
                  {countdown.deadlineMs !== null && (
                    <span>срок {formatCountdown(countdown.deadlineMs)}</span>
                  )}
                  {countdown.irreversibleMs !== null && (
                    <span>необратимо {formatCountdown(countdown.irreversibleMs)}</span>
                  )}
                  {countdown.beforeCheckpoint && (
                    <span className="kshvi-dec-section-warn">Срок короче контрольной точки</span>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}