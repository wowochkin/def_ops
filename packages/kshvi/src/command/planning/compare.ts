import { VARIANT_ROWS } from './variant-rows';
import type { VariantResult } from './variant-result';

const TIME = /^\d{2}:\d{2}$/;

const num = (value: number | string | null | undefined): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const fmt = (value: number): string => String(Math.round(value * 10) / 10).replace('.', ',');

/** Лучшие значения по строкам (`better`) и вывод одной фразой; равные значения — все варианты. */
export function compareVariants(
  results: readonly VariantResult[],
  labels: Readonly<Record<string, string>>,
): Readonly<{ best: Record<string, readonly string[]>; summary: string }> {
  const best: Record<string, readonly string[]> = {};
  for (const row of VARIANT_ROWS) {
    if (!row.better) continue;
    const values = results.flatMap(r => { const v = num(r.rows[row.id]); return v === null ? [] : [{ id: r.arrowId, v }]; });
    if (!values.length) continue;
    const top = (row.better === 'higher' ? Math.max : Math.min)(...values.map(x => x.v));
    best[row.id] = values.filter(x => x.v === top).map(x => x.id);
  }

  const label = (id: string): string => labels[id] ?? id;
  const taken = results
    .flatMap(r => { const t = r.rows['day.taken']; return typeof t === 'string' && TIME.test(t) ? [{ id: r.arrowId, t }] : []; })
    .sort((a, b) => a.t.localeCompare(b.t));
  if (taken.length) return { best, summary: `Вариант ${label(taken[0]!.id)}: рубеж взят к ${taken[0]!.t} при наименьших потерях` };

  const scored = results
    .flatMap(r => { const depth = num(r.rows['day.depth']); return depth === null ? [] : [{ id: r.arrowId, depth, kept: num(r.rows['pot.own.kept']) ?? -Infinity }]; })
    .sort((a, b) => b.depth - a.depth || b.kept - a.kept);
  const first = scored[0];
  if (!first) return { best, summary: '' };
  const second = scored[1];
  if (second && second.depth === first.depth && Number.isFinite(first.kept)) {
    return { best, summary: `Вариант ${label(first.id)} сохранил больше потенциала (${fmt(first.kept)} %)` };
  }
  return { best, summary: `Ни один вариант не взял рубеж; дальше всех продвинулся вариант ${label(first.id)} (${fmt(first.depth)} км)` };
}
