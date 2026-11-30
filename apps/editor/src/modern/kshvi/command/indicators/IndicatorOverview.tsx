import type { CSSProperties, JSX } from 'react';
import { COMMAND_INDICATORS, type CommandIndicatorGroup } from '@def-ops/kshvi/command';
import type { IndicatorView } from './indicator-model';
import { IndicatorTile } from './IndicatorTile';

export const GROUP_COLORS: Readonly<Record<CommandIndicatorGroup, string>> = {
  'Личный состав': '#4a9fd4',
  'Техника': '#7cb87a',
  'Огонь': '#e07b39',
  'ГСМ и подвоз': '#c9a227',
  'Темп и план': '#9b7ed8',
  'Небо': '#5bc0de',
  'ПВО': '#6ab04c',
  'РЭБ и связь': '#8e7cc3',
  'Разведка и осведомлённость': '#45b7aa',
  'Инженерия': '#a67c52',
  'Медицина': '#e17055',
  'Морально-психологическое состояние': '#b5838d',
  'Противник по своим сведениям': '#d63031',
  'Погода и местность': '#74b9ff',
  'Нагрузка штаба': '#636e72',
};

const CATALOG_ORDER = COMMAND_INDICATORS.map(item => item.id);

function sortByCatalog(views: readonly IndicatorView[]): readonly IndicatorView[] {
  const order = new Map(CATALOG_ORDER.map((id, index) => [id, index]));
  return [...views].sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
}

export function IndicatorOverview(props: Readonly<{ views: readonly IndicatorView[] }>): JSX.Element {
  const ordered = sortByCatalog(props.views);

  return (
    <section className="ind-overview" data-overview aria-label="Обзор показателей">
      <div className="ind-overview__grid">
        {ordered.map(view => {
          const groupColor = GROUP_COLORS[view.group];
          const cellStyle = { ['--ind-group-color' as string]: groupColor } as CSSProperties;
          return (
            <div
              key={view.id}
              className="ind-overview__cell"
              data-group={view.group}
              data-group-color={groupColor}
              style={cellStyle}
            >
              <div className="ind-overview__group-bar" style={{ backgroundColor: groupColor }} aria-hidden />
              <IndicatorTile view={view} density="compact" />
            </div>
          );
        })}
      </div>
    </section>
  );
}