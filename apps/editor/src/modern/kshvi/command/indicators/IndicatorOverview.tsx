import { useMemo, useState, type CSSProperties, type JSX } from 'react';
import { COMMAND_INDICATORS, type CommandIndicatorGroup, type IndicatorStatus } from '@def-ops/kshvi/command';
import { COMMAND_NEUTRAL } from '../palette';
import type { IndicatorView } from './indicator-model';
import { IndicatorTile } from './IndicatorTile';
import { STATUS_COLORS, StatusMark } from './StatusMark';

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
  'Боевой потенциал': overview[15]!,
};

const CATALOG_ORDER = COMMAND_INDICATORS.map(item => item.id);
const GROUP_ORDER: readonly CommandIndicatorGroup[] = [...new Set(COMMAND_INDICATORS.map(item => item.group))];

/** Сколько показателей группы видно в свёрнутом виде. */
const COLLAPSED_ROWS = 2;

const STATUS_ORDER: readonly IndicatorStatus[] = ['BREAK', 'WARN', 'OK', 'NO_PLAN', 'UNKNOWN'];
const STATUS_SUMMARY: Readonly<Record<IndicatorStatus, string>> = {
  BREAK: 'сорвано',
  WARN: 'отстаёт',
  OK: 'в плане',
  NO_PLAN: 'без плана',
  UNKNOWN: 'неизвестно',
};

/** Что оператор развернул или свернул сам — держится, пока открыт пульт. */
const userOpen = new Map<CommandIndicatorGroup, boolean>();

function sortByCatalog(views: readonly IndicatorView[]): readonly IndicatorView[] {
  const order = new Map(CATALOG_ORDER.map((id, index) => [id, index]));
  return [...views].sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
}

function worstStatus(views: readonly IndicatorView[]): IndicatorStatus {
  return STATUS_ORDER.find(status => views.some(view => view.status === status)) ?? 'UNKNOWN';
}

/** Группа сама раскрывается, когда в ней срыв, отставание или показатель, задетый решением. */
function needsAttention(views: readonly IndicatorView[]): boolean {
  return views.some(view => view.status === 'BREAK' || view.status === 'WARN' || view.highlighted || view.justBroke);
}

function GroupCard(props: Readonly<{
  group: CommandIndicatorGroup;
  views: readonly IndicatorView[];
  open: boolean;
  onToggle(): void;
}>): JSX.Element {
  const { group, views, open } = props;
  const groupColor = GROUP_COLORS[group];
  const counts = STATUS_ORDER
    .map(status => ({ status, count: views.filter(view => view.status === status).length }))
    .filter(item => item.count > 0);
  const worst = worstStatus(views);
  const shown = open ? views : views.slice(0, COLLAPSED_ROWS);
  const hidden = views.length - shown.length;
  const summary = counts
    .filter(item => item.status === 'BREAK' || item.status === 'WARN')
    .map(item => `${STATUS_SUMMARY[item.status]}: ${item.count}`)
    .join(', ') || STATUS_SUMMARY[worst];

  return (
    <section
      className="ind-group"
      data-group={group}
      data-group-color={groupColor}
      data-open={open ? 'true' : 'false'}
      data-worst={worst}
      style={{ ['--ind-group-color' as string]: groupColor } as CSSProperties}
    >
      <button
        type="button"
        className="ind-group__head"
        aria-expanded={open}
        aria-label={`${group}: ${summary}. ${open ? 'Свернуть' : 'Развернуть'}`}
        onClick={props.onToggle}
      >
        <span className="ind-group__chevron" aria-hidden>{open ? '▾' : '▸'}</span>
        <span className="ind-group__title">{group}</span>
        <StatusMark status={worst} />
        <span className="ind-group__summary">{summary}</span>
      </button>
      <div className="ind-group__bar" aria-hidden>
        {counts.map(item => (
          <span
            key={item.status}
            data-status={item.status}
            style={{ flexGrow: item.count, backgroundColor: STATUS_COLORS[item.status] }}
          />
        ))}
      </div>
      <div className="ind-group__rows">
        {shown.map(view => (
          <IndicatorTile key={view.id} view={view} density="row" />
        ))}
      </div>
      {hidden > 0 && (
        <button type="button" className="ind-group__more" onClick={props.onToggle}>
          {`ещё ${hidden} — развернуть`}
        </button>
      )}
    </section>
  );
}

export function IndicatorOverview(props: Readonly<{ views: readonly IndicatorView[] }>): JSX.Element {
  const [, setRevision] = useState(0);
  const groups = useMemo(() => {
    const ordered = sortByCatalog(props.views);
    return GROUP_ORDER
      .map(group => ({ group, views: ordered.filter(view => view.group === group) }))
      .filter(item => item.views.length > 0);
  }, [props.views]);

  const isOpen = (group: CommandIndicatorGroup, views: readonly IndicatorView[]): boolean =>
    userOpen.get(group) ?? needsAttention(views);
  const setAll = (open: boolean): void => {
    for (const item of groups) userOpen.set(item.group, open);
    setRevision(value => value + 1);
  };

  return (
    <section className="ind-overview" data-overview aria-label="Обзор показателей">
      <div className="ind-overview__tools">
        <span className="ind-overview__hint">
          Показатели собраны по разделам. Раздел со срывом или отставанием раскрыт сам.
        </span>
        <button type="button" onClick={() => setAll(true)}>Развернуть все</button>
        <button type="button" onClick={() => setAll(false)}>Свернуть все</button>
      </div>
      <div className="ind-overview__grid">
        {groups.map(item => {
          const open = isOpen(item.group, item.views);
          return (
            <GroupCard
              key={item.group}
              group={item.group}
              views={item.views}
              open={open}
              onToggle={() => {
                userOpen.set(item.group, !open);
                setRevision(value => value + 1);
              }}
            />
          );
        })}
      </div>
    </section>
  );
}

/** Для тестов: забыть, что оператор разворачивал. */
export function resetOverviewState(): void {
  userOpen.clear();
}
