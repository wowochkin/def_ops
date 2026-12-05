import { COMMAND_MODES, type CommandMode } from '@def-ops/kshvi/command';
import type { ExerciseCard } from '../kshvi-api';

/** Планирование удара — работа командующего, как и проведение «против компьютера»: нужны оба полномочия. */
export function canPlanStrike(authorities: readonly string[]): boolean {
  return authorities.includes('exercise:conduct') && authorities.includes('command:decide');
}

export type StrikeScenarioSummary = Readonly<{
  modes: readonly CommandMode[];
  sides: readonly Readonly<{ sideId: string; title: string }>[];
  isBlue(sideId: string): boolean;
}>;

/**
 * Сводка командного режима из проекции карточки для участника (сервер кладёт её в `commandSummary`, когда полной редакции нет):
 * режимы, играемые стороны с названиями и цветом. `null` — сводки нет или она не читается.
 */
export function strikeSummaryOf(card: ExerciseCard): StrikeScenarioSummary | null {
  const revision = card.revisions.find(item => item.revision === card.revision);
  const payload = revision?.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const summary = (payload as { commandSummary?: unknown }).commandSummary;
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return null;
  const { modes, sides } = summary as { modes?: unknown; sides?: unknown };
  if (!Array.isArray(modes) || !Array.isArray(sides)) return null;
  const known = COMMAND_MODES.filter(mode => modes.includes(mode));
  if (known.length === 0) return null;
  const parsed = sides.flatMap(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const side = item as { sideId?: unknown; title?: unknown; color?: unknown; playable?: unknown };
    if (typeof side.sideId !== 'string') return [];
    return [{ sideId: side.sideId, title: typeof side.title === 'string' ? side.title : side.sideId, blue: side.color === 'blue', playable: side.playable === true }];
  });
  const blue = new Set(parsed.filter(side => side.blue).map(side => side.sideId));
  return {
    modes: known,
    sides: parsed.filter(side => side.playable).map(({ sideId, title }) => ({ sideId, title })),
    isBlue: sideId => blue.has(sideId),
  };
}
