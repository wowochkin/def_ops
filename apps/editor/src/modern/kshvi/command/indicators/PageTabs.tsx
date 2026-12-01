import type { JSX } from 'react';
import { COMMAND_INDICATORS, type CommandIndicatorGroup } from '@def-ops/kshvi/command';
import { Quantity } from '../Quantity';
import { CHART_PAGE_GROUPS, type ChartPageId } from './chart-catalog';

export type PageId = 'OVERVIEW' | ChartPageId;

const overviewGroups: readonly CommandIndicatorGroup[] = (() => {
  const seen = new Set<CommandIndicatorGroup>();
  const groups: CommandIndicatorGroup[] = [];
  for (const item of COMMAND_INDICATORS) {
    if (seen.has(item.group)) continue;
    seen.add(item.group);
    groups.push(item.group);
  }
  return groups;
})();

export const PAGES: readonly Readonly<{ id: PageId; label: string; groups: readonly CommandIndicatorGroup[] }>[] = [
  { id: 'OVERVIEW', label: 'Обзор', groups: overviewGroups },
  { id: 'FORCES', label: 'Силы и потери', groups: CHART_PAGE_GROUPS.FORCES },
  { id: 'FIRE_SUPPLY', label: 'Огонь и снабжение', groups: CHART_PAGE_GROUPS.FIRE_SUPPLY },
  { id: 'SKY_COMMS', label: 'Небо и связь', groups: CHART_PAGE_GROUPS.SKY_COMMS },
  { id: 'INTEL_WEATHER', label: 'Разведка и обстановка', groups: CHART_PAGE_GROUPS.INTEL_WEATHER },
  { id: 'PLAN_STAFF', label: 'План и штаб', groups: CHART_PAGE_GROUPS.PLAN_STAFF },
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