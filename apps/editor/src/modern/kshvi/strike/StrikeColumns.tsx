import type { JSX } from 'react';
import { VARIANT_ROWS, type VariantRow } from '@def-ops/kshvi/command';
import type { PlanningOutcome, PlanningView } from '../kshvi-api';

const POTENTIAL_GROUP = 'Боевой потенциал';

function failedOf(outcome: PlanningOutcome | undefined): string | null {
  return outcome && 'failed' in outcome ? outcome.failed : null;
}

function valueOf(outcome: PlanningOutcome | undefined, rowId: string): number | string | null {
  return outcome && 'rows' in outcome ? outcome.rows[rowId] ?? null : null;
}

const WHOLE_UNITS = new Set(['чел.', 'шт.', 'частей', 'залпов', 'ударов', 'усл. ед.']);

/** Люди, техника и счётные величины — целыми; километры, проценты, темп и соотношения — с одним знаком; строки как есть. */
export function formatValue(value: number | string | null, unit: string): string {
  if (value === null) return '—';
  if (typeof value === 'string') return value;
  const digits = WHOLE_UNITS.has(unit) ? 0 : 1;
  return value.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Экран 1, этап результатов: колонка на вариант, строки по группам; лучшее подсвечено, выбор — за оператором. */
export function StrikeColumns(props: Readonly<{
  view: PlanningView;
  selectedArrowId: string | null;
  onSelect(arrowId: string): void;
  onBreakdown(arrowId: string, rowId: string): void;
}>): JSX.Element {
  const { view, selectedArrowId } = props;
  const { arrows, results, summary, best } = view.record;
  const outcomes = arrows.map((arrow) => results?.find((r) => r.arrowId === arrow.id));

  const rows = VARIANT_ROWS.filter((row) => outcomes.some((o) => valueOf(o, row.id) !== null));
  const groups: { title: string; rows: VariantRow[] }[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.title === row.group) last.rows.push(row);
    else groups.push({ title: row.group, rows: [row] });
  }
  const failed = outcomes.map(failedOf);
  const failedCount = failed.filter((f) => f).length;

  return <section className="strike-columns" aria-label="Сравнение вариантов">
    <p role="status" className="strike-columns__summary">
      <span>Расчёт завершён{failedCount > 0 ? `, не рассчитано вариантов: ${failedCount}` : ''}.</span> {summary && <strong>{summary}</strong>}
    </p>
    <div className="strike-columns__head" style={{ gridTemplateColumns: `repeat(${arrows.length}, minmax(0, 1fr))` }}>
      {arrows.map((arrow, index) => {
        const selected = arrow.id === selectedArrowId;
        return <button key={arrow.id} type="button" className="strike-columns__pick" aria-label={`Выбрать Вар. ${index + 1}`} aria-pressed={selected} data-selected={selected}
          onClick={() => props.onSelect(arrow.id)}>
          <span className="strike-columns__badge">{index + 1}</span>
          <span style={{ fontWeight: selected ? 700 : 400 }}>Вар. {index + 1}</span>
          {failed[index] && <span className="strike-columns__failed">не рассчитан</span>}
        </button>;
      })}
    </div>
    {failed.some((f) => f) && <ul className="strike-columns__reasons">
      {arrows.map((arrow, index) => failed[index] && <li key={arrow.id}>Вар. {index + 1}: {failed[index]}</li>)}
    </ul>}
    {groups.map((group) => <div key={group.title} className="strike-columns__group">
      <h3>{group.title}</h3>
      <table>
        <tbody>
          {group.rows.map((row) => <tr key={row.id}>
            <th scope="row">
              {row.title}
              {row.unit && <small> {row.unit}</small>}
              {row.hint && <span className="strike-columns__hint" tabIndex={0} title={row.hint} aria-label={`${row.title}: ${row.hint}`}> ⓘ</span>}
            </th>
            {arrows.map((arrow, index) => {
              const isBest = (best?.[row.id] ?? []).includes(arrow.id);
              const text = failed[index] ? '—' : formatValue(valueOf(outcomes[index], row.id), row.unit);
              return <td key={arrow.id} data-best={isBest} data-selected={arrow.id === selectedArrowId}>
                {group.title === POTENTIAL_GROUP && !failed[index]
                  ? <button type="button" className="strike-columns__cell-open" aria-label={`Вар. ${index + 1}: ${row.title}`} title="Развёртка расчёта — на экране 3"
                    onClick={() => props.onBreakdown(arrow.id, row.id)}>{text}</button>
                  : text}
                {isBest && <span className="strike-columns__sr"> лучшее</span>}
              </td>;
            })}
          </tr>)}
        </tbody>
      </table>
      {group.rows.some((row) => row.hint) && <ul className="strike-columns__notes">
        {group.rows.filter((row) => row.hint).map((row) => <li key={row.id}>ⓘ {row.title}: {row.hint}</li>)}
      </ul>}
    </div>)}
  </section>;
}
