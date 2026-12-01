import type { CSSProperties, JSX } from 'react';
import { COMMAND_INDICATORS, type CommandIndicatorGroup } from '@def-ops/kshvi/command';
import { COMMAND_NEUTRAL } from '../palette';
import type { IndicatorView } from './indicator-model';
import { IndicatorTile } from './IndicatorTile';

const overview = COMMAND_NEUTRAL.indicatorOverview;

export const GROUP_COLORS: Readonly<Record<CommandIndicatorGroup, string>> = {
  'Личный состав': overview[0]!,
  'Техника': overview[1]!,
  'Огонь': overview[2]!,
  'ГСМ и подвоз': overview[3]!,
  'Темп и план': overview[4]!,
  'Небо': overview[5]!,
  'ПВО': overview[6]!,
  'РЭБ и связь': overview[7]!,
  'Разведка и осведомлённость': overview[8]!,
  'Инженерия': overview[9]!,
  'Медицина': overview[10]!,
  'Морально-психологическое состояние': overview[11]!,
  'Противник по своим сведениям': overview[12]!,
  'Погода и местность': overview[13]!,
  'Нагрузка штаба': overview[14]!,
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