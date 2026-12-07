import { useEffect, useRef, useState } from 'react';
import {
  aiDecisionMessages,
  parseAiDecisions,
  type AiCatalogOption,
  type AiPick,
} from './ai-decisions';

export type AiBoardPhase = 'off' | 'drawing' | 'ready' | 'down';

export type AiAsk = (messages: ReturnType<typeof aiDecisionMessages>, signal: AbortSignal) => Promise<unknown>;

export function useAiDecisions(input: Readonly<{
  enabled: boolean;
  catalog: readonly AiCatalogOption[];
  ask: AiAsk | null;
}>): Readonly<{ phase: AiBoardPhase; note: string | null; picks: readonly AiPick[]; ask: () => void }> {
  const [phase, setPhase] = useState<AiBoardPhase>('off');
  const [note, setNote] = useState<string | null>(null);
  const [picks, setPicks] = useState<readonly AiPick[]>([]);
  // Модель спрашивается один раз на открытую обстановку и по кнопке: черновики она не создаёт, прогнозы не считаются.
  const finished = useRef(false);
  const [round, setRound] = useState(0);
  const catalogRef = useRef(input.catalog);
  catalogRef.current = input.catalog;
  const signature = input.catalog.map(item => item.key).join('\n');

  useEffect(() => {
    if (signature.length === 0) {
      finished.current = false;
      setPhase('off');
      setPicks([]);
      setNote(null);
    }
  }, [signature]);

  const hasCatalog = signature.length > 0;
  useEffect(() => {
    if (!input.enabled || !input.ask || !hasCatalog) return undefined;
    if (finished.current) return undefined;
    const ask = input.ask;
    const catalog = catalogRef.current;
    const controller = new AbortController();
    let cancelled = false;
    setPhase('drawing');
    setNote(null);
    setPicks([]);
    const messages = aiDecisionMessages(catalog);
    void ask(messages, controller.signal).then(async raw => {
      if (cancelled) return null;
      let parsed = parseAiDecisions(raw, catalog);
      if (parsed.picks.length === 0 && !controller.signal.aborted) {
        const again = await ask([
          ...messages,
          { role: 'user', content: 'Номер обязателен. Верни номер варианта из списка, по одному на секцию.' },
        ], controller.signal);
        if (!cancelled) {
          const second = parseAiDecisions(again, catalog);
          if (second.picks.length > 0) parsed = second;
        }
      }
      return parsed;
    }).then(parsed => {
      if (cancelled || !parsed) return;
      if (parsed.unreadable || parsed.picks.length === 0) {
        finished.current = true;
        setPicks([]);
        setPhase('down');
        setNote(parsed.unreadable
          ? 'Ответ модели не разобран. Ниже варианты по правилам.'
          : 'Модель не выбрала допустимый вариант. Ниже варианты по правилам.');
        return;
      }
      finished.current = true;
      setPicks(parsed.picks);
      setPhase('ready');
      setNote(null);
    }).catch(() => {
      if (cancelled || controller.signal.aborted) return;
      finished.current = true;
      setPhase('down');
      setNote('Модель не ответила. Ниже варианты по правилам.');
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [input.enabled, input.ask, hasCatalog, round]);

  const ask = () => {
    finished.current = false;
    setRound(value => value + 1);
  };
  const keys = new Set(input.catalog.map(item => item.key));
  return { phase, note, picks: picks.filter(pick => keys.has(pick.key)), ask };
}
