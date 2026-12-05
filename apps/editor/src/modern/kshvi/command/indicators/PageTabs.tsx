import type { JSX } from 'react';
import { COMMAND_INDICATORS, type CommandIndicatorGroup } from '@def-ops/kshvi/command';
import { Quantity } from '../Quantity';

export type PageId = 'OVERVIEW' | 'SITUATION' | 'TASKS' | 'INTENT';

const overviewGroups: readonly CommandIndicatorGroup[] = [...new Set(COMMAND_INDICATORS.map(item => item.group))];

export const PAGES: readonly Readonly<{ id: PageId; label: string; groups: readonly CommandIndicatorGroup[] }>[] = [
  { id: 'OVERVIEW', label: 'Сводка', groups: overviewGroups },
  { id: 'SITUATION', label: 'Обстановка', groups: [] },
  { id: 'TASKS', label: 'Боевые задачи', groups: [] },
  { id: 'INTENT', label: 'Замысел', groups: [] },
];

export function PageTabs(props: Readonly<{
  pages: typeof PAGES;
  active: PageId;
  badges: Readonly<Record<PageId, Readonly<{ breaks: number; highlighted: number }>>>;
  onSelect(id: PageId): void;
}>): JSX.Element {
  return (
    <nav className="ind-page-tabs" aria-label="Листы показателей">
      <ul className="ind-page-tabs__list">
        {props.pages.map(page => {
          const badge = props.badges[page.id];
          const isActive = props.active === page.id;
          return (
            <li key={page.id} className="ind-page-tabs__item">
              <button
                type="button"
                className="ind-page-tabs__button"
                aria-current={isActive ? 'page' : undefined}
                data-page={page.id}
                onClick={() => props.onSelect(page.id)}
              >
                <span className="ind-page-tabs__label">{page.label}</span>
                {badge.breaks > 0 ? (
                  <span className="ind-page-tabs__badge ind-page-tabs__badge--break" data-badge="breaks">
                    <Quantity value={badge.breaks} unit="ед." />
                  </span>
                ) : null}
                {badge.highlighted > 0 ? (
                  <span className="ind-page-tabs__badge ind-page-tabs__badge--highlight" data-badge="highlighted">
                    <Quantity value={badge.highlighted} unit="ед." />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}