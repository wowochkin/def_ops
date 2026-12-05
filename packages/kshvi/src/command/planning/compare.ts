import { VARIANT_ROWS } from './variant-rows';
import type { VariantResult } from './variant-result';

const TIME = /^\d{2}:\d{2}$/;

const num = (value: number | string | null | undefined): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const fmt = (value: number): string => String(Math.round(value * 10) / 10).replace('.', ',');

/** Лучшие значения по строкам (`better`) и вывод одной фразой; равные значения — все варианты. Подпись варианта — как есть («Вариант 1»). */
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
  const losses = (r: VariantResult): number | null => {
    const killed = num(r.rows['own.killed']);
    const wounded = num(r.rows['own.wounded']);
    return killed === null || wounded === null ? null : killed + wounded;
  };
  const taken = results
    .flatMap(r => { const at = r.lineTakenAt ? Date.parse(r.lineTakenAt) : NaN; return Number.isNaN(at) ? [] : [{ r, at }]; })
    .sort((x, y) => x.at - y.at);
  if (taken.length) {
    const { r } = taken[0]!;
    const time = typeof r.rows['day.taken'] === 'string' && TIME.test(r.rows['day.taken']) ? r.rows['day.taken'] : null;
    const head = `${label(r.arrowId)}: рубеж взят${time ? ` к ${time}` : ''}`;
    const own = losses(r);
    const all = results.flatMap(x => { const l = losses(x); return l === null ? [] : [l]; });
    if (own === null || !all.length) return { best, summary: head };
    return { best, summary: own === Math.min(...all) ? `${head} при наименьших потерях` : `${head}, потери ${fmt(own)} чел.` };
  }

  const scored = results
    .flatMap(r => { const depth = num(r.rows['day.depth']); return depth === null ? [] : [{ id: r.arrowId, depth, kept: num(r.rows['pot.own.kept']) ?? -Infinity }]; })
    .sort((a, b) => b.depth - a.depth || b.kept - a.kept);
  const first = scored[0];
  if (!first) return { best, summary: '' };
  const second = scored[1];
  if (second && second.depth === first.depth && Number.isFinite(first.kept)) {
    return { best, summary: `${label(first.id)} сохранил больше потенциала (${fmt(first.kept)} %)` };
  }
  return { best, summary: `Ни один вариант не взял рубеж; дальше всех продвинулся: ${label(first.id)} (${fmt(first.depth)} км)` };
}
