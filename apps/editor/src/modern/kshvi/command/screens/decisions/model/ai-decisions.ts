import { extractJson, type ChatMessage } from '@def-ops/staff-service/llm';
import type { ConstructorState } from './constructor-state';
import type { SuggestedSection } from './suggested';

export type AiCatalogOption = Readonly<{
  /** Короткий номер в запросе к модели. Длинный ключ секции модель не копирует и отвечает пустым списком. */
  n: number;
  key: string;
  sectionId: string;
  sectionTitle: string;
  /** Обстановка по секции: срок, срочность и показатели — единственный источник чисел для причины. */
  sectionFacts: string;
  actionTypeId: string;
  label: string;
  unitsLabel: string;
  targetLabel: string | null;
  resourceLabel: string | null;
  allowedText: string;
  state: ConstructorState;
}>;

export type AiPick = Readonly<{
  key: string;
  sectionId: string;
  actionTypeId: string;
  label: string;
  unitsLabel: string;
  targetLabel: string | null;
  resourceLabel: string | null;
  reason: string;
  state: ConstructorState;
}>;

export type AiParseResult = Readonly<{
  picks: readonly AiPick[];
  dropped: number;
  unreadable: boolean;
}>;

/** Сколько решений по одной секции модель может выбрать: основное и запасное. */
export const AI_MAX_PER_SECTION = 2;

export const AI_DECISION_FALLBACK_REASON = 'Допустимый вариант по сведениям стороны.';

/** Схема ответа: номер варианта из списка и короткая причина. Состав решения берётся из каталога. */
export const AI_DECISION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    decisions: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          n: { type: 'integer' },
          reason: { type: 'string' },
        },
        required: ['n', 'reason'],
      },
    },
  },
  required: ['decisions'],
} as const;

/** Варианты, которые уже можно собрать командой: цель указана, силы и расход подобраны экраном. */
function sectionFacts(section: SuggestedSection['section']): string {
  const parts = section.situation
    .filter(item => item.value !== null && item.value !== '')
    .slice(0, 6)
    .map(item => `${item.label} ${item.value}${item.unit ? ` ${item.unit}` : ''}`);
  if (section.deadlineAt) parts.push(`срок ${section.deadlineAt.slice(11, 16)}`);
  parts.push(`срочность ${Math.round(section.urgency * 100) / 100}`);
  return parts.join('; ');
}

export function aiDecisionCatalog(rows: readonly SuggestedSection[]): readonly AiCatalogOption[] {
  let n = 0;
  return rows.flatMap(row =>
    row.variants.flatMap(variant => {
      const actionTypeId = variant.state.actionTypeId;
      if (!actionTypeId || variant.needsTarget) return [];
      n += 1;
      const facts = sectionFacts(row.section);
      const allowedText = [row.section.title, facts, variant.label, variant.unitsLabel, variant.targetLabel, variant.resourceLabel, String(n)]
        .filter((part): part is string => Boolean(part))
        .join(' ');
      return [{
        n,
        key: `${row.section.id}::${actionTypeId}`,
        sectionId: row.section.id,
        sectionTitle: row.section.title,
        sectionFacts: facts,
        actionTypeId,
        label: variant.label,
        unitsLabel: variant.unitsLabel,
        targetLabel: variant.targetLabel,
        resourceLabel: variant.resourceLabel,
        allowedText,
        state: variant.state,
      }];
    }),
  );
}

export function aiDecisionMessages(catalog: readonly AiCatalogOption[]): ChatMessage[] {
  const sections = new Map<string, AiCatalogOption[]>();
  for (const option of catalog) sections.set(option.sectionId, [...(sections.get(option.sectionId) ?? []), option]);
  const blocks = [...sections.values()].map(options => [
    `Секция «${options[0]!.sectionTitle}». Обстановка: ${options[0]!.sectionFacts}.`,
    ...options.map(option => [
      `${option.n}. ${option.label}.`,
      `Силы: ${option.unitsLabel}.`,
      `Цель: ${option.targetLabel ?? 'без цели'}.`,
      `Расход: ${option.resourceLabel ?? 'без расхода'}.`,
    ].join(' ')),
  ].join('\n'));
  return [
    {
      role: 'system',
      content: [
        'Ты помогаешь штабу собрать решения для командно-штабного учения.',
        'Выбираешь только номера из списка.',
        `По каждой секции выбери до ${AI_MAX_PER_SECTION} вариантов: основной и, если он осмысленно дополняет первый, запасной. Секцию, где нечего советовать, пропусти.`,
        'Порядок в ответе — по важности: сначала самые срочные секции и самые сильные варианты.',
        'Причина — одно короткое предложение по-русски: почему именно этот вариант при обстановке секции. Только факты из блока секции и строки варианта, без новых чисел.',
        'Номер обязателен: хотя бы один вариант из списка.',
      ].join(' '),
    },
    {
      role: 'user',
      content: `${blocks.join('\n\n')}\n\nВерни номера выбранных вариантов.`,
    },
  ];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function cleanReason(reason: string, allowed: string): string {
  const text = reason.replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!text) return AI_DECISION_FALLBACK_REASON;
  const numbers = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  for (const token of numbers) {
    const dotted = token.replace(',', '.');
    if (!allowed.includes(token) && !allowed.includes(dotted)) return AI_DECISION_FALLBACK_REASON;
  }
  return text;
}

/** Ответ модели → готовые состояния конструктора. Чужой ключ отбрасывается, состав решения не переписывается. */
export function parseAiDecisions(raw: unknown, catalog: readonly AiCatalogOption[]): AiParseResult {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = extractJson(raw);
    } catch {
      return { picks: [], dropped: 0, unreadable: true };
    }
  }
  const root = asRecord(data);
  const list = root && Array.isArray(root.decisions) ? root.decisions : null;
  if (!list) return { picks: [], dropped: 0, unreadable: true };

  const byKey = new Map(catalog.map(item => [item.key, item]));
  const byN = new Map(catalog.map(item => [item.n, item]));
  const perSection = new Map<string, number>();
  const seenNumbers = new Set<number>();
  const picks: AiPick[] = [];
  let dropped = 0;
  for (const item of list) {
    const row = asRecord(item);
    if (!row) {
      dropped += 1;
      continue;
    }
    const numbered = typeof row.n === 'number' ? row.n : typeof row.n === 'string' && /^\d+$/.test(row.n) ? Number(row.n) : null;
    const key = typeof row.key === 'string'
      ? row.key.trim()
      : typeof row.sectionId === 'string' && typeof row.actionTypeId === 'string'
        ? `${row.sectionId.trim()}::${row.actionTypeId.trim()}`
        : '';
    const option = (numbered !== null ? byN.get(numbered) : undefined) ?? byKey.get(key);
    if (!option || seenNumbers.has(option.n) || (perSection.get(option.sectionId) ?? 0) >= AI_MAX_PER_SECTION) {
      dropped += 1;
      continue;
    }
    seenNumbers.add(option.n);
    perSection.set(option.sectionId, (perSection.get(option.sectionId) ?? 0) + 1);
    picks.push({
      key: option.key,
      sectionId: option.sectionId,
      actionTypeId: option.actionTypeId,
      label: option.label,
      unitsLabel: option.unitsLabel,
      targetLabel: option.targetLabel,
      resourceLabel: option.resourceLabel,
      reason: cleanReason(typeof row.reason === 'string' ? row.reason : '', option.allowedText),
      state: option.state,
    });
  }
  return { picks, dropped, unreadable: false };
}
