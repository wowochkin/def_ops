import { useEffect, useRef, useState, type JSX } from 'react';
import type { IntentAssessment } from '@def-ops/kshvi/command';

const POLL_MS = 10_000;

const PHASE_LABELS: Readonly<Record<IntentAssessment['ours']['phase'], string>> = {
  PREPARATION: 'Подготовка',
  ASSAULT: 'Атака',
  EXPLOITATION: 'Развитие успеха',
  DONE: 'Завершён',
};

const TONE_MARKS: Readonly<Record<IntentAssessment['notes'][number]['tone'], string>> = {
  good: '✓ верно',
  warn: '! внимание',
  bad: '✕ ошибка',
};

const ru = (value: number): string => value.toFixed(1).replace('.', ',');
const clock = (iso: string): string => iso.slice(11, 16);
const list = (items: readonly string[]): string => (items.length > 0 ? items.join(', ') : '—');

/** `undefined` — ещё не спрашивали, `null` — принятого плана нет (лист не показывается). Опрос раз в 10 с, пока лист виден. */
export function useIntentAssessment(
  load: (signal: AbortSignal) => Promise<IntentAssessment | null>,
  active: boolean,
): IntentAssessment | null | undefined {
  const [state, setState] = useState<IntentAssessment | null | undefined>(undefined);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(false);

  const fetchOnce = (): void => {
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    load(own.signal).then(
      result => { if (!own.signal.aborted) setState(result); },
      () => undefined,
    );
  };

  useEffect(() => {
    fetchOnce();
    return () => controller.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    if (!active) return;
    if (mounted.current) fetchOnce();
    mounted.current = true;
    const timer = window.setInterval(fetchOnce, POLL_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, active]);

  return state;
}

export function IntentPage(props: Readonly<{ assessment: IntentAssessment }>): JSX.Element {
  const { ours, theirs, ratio, notes } = props.assessment;
  return (
    <div className="ind-intent" data-testid="intent-page">
      <section className="ind-intent__block" data-block="ours">
        <h2>Наш замысел</h2>
        <p className="ind-intent__lead">
          <strong>{ours.arrowLabel}</strong> · фаза: {PHASE_LABELS[ours.phase]}
        </p>
        <p>
          Задача дня: {ours.dayLineTaken ? 'рубеж взят' : ours.remainingKm === null ? 'остаток неизвестен' : `до рубежа ${ru(ours.remainingKm)} км`}
        </p>
        <dl className="ind-intent__groups">
          <dt>Ударная группировка</dt><dd>{list(ours.strike)}</dd>
          <dt>Второй эшелон</dt><dd>{list(ours.echelon)}</dd>
          <dt>Резерв</dt><dd>{list(ours.reserve)}</dd>
          <dt>Огонь</dt><dd>{list(ours.fires)}</dd>
        </dl>
      </section>
      <section className="ind-intent__block" data-block="theirs">
        <h2>Замысел противника — по данным модели</h2>
        {theirs?.directionName ? (
          <>
            <p className="ind-intent__lead">Основные усилия: <strong>{theirs.directionName}</strong></p>
            {theirs.decidedAt ? <p>Решение принято в {clock(theirs.decidedAt)} (время модели)</p> : null}
            <p>Причины: {list(theirs.reasons)}</p>
            <p>Введено резервов: {theirs.reserveCommitted}</p>
          </>
        ) : <p>Решение об основных усилиях ещё не принято</p>}
      </section>
      <section className="ind-intent__block" data-block="notes">
        <h2>Сопоставление и оценка</h2>
        <p className="ind-intent__lead">
          Соотношение на направлении: {ratio.now === null ? 'не определено' : `${ru(ratio.now)}:1`}, нужно {ratio.needed}:1
        </p>
        <ul className="ind-intent__notes">
          {notes.map((note, index) => (
            <li key={index} data-tone={note.tone}>
              <span className="ind-intent__mark">{TONE_MARKS[note.tone]}</span> {note.text}
            </li>
          ))}
        </ul>
        <p className="ind-intent__at" data-testid="intent-at">Оценка на {clock(props.assessment.at)} (время модели)</p>
      </section>
    </div>
  );
}
