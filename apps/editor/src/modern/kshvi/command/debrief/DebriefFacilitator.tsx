import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import {
  DebriefHttpError,
  getCommandDebrief,
  getDebriefOperation,
  openCommandDebrief,
  type CommandDebriefResponse,
  type DebriefOperationPayload,
} from './debrief-client';
import { DebriefView } from './DebriefView';
import './debrief.css';

function formatOpenedAt(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DebriefFacilitator(props: Readonly<{
  exerciseId: string;
  sessionId: string;
  canReadTruth: boolean;
}>): JSX.Element {
  const [response, setResponse] = useState<CommandDebriefResponse | null>(null);
  const [operation, setOperation] = useState<DebriefOperationPayload | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage(null);
    setResponse(null);
    setOperation(null);

    void (async () => {
      try {
        const debrief = await getCommandDebrief(props.exerciseId, props.sessionId);
        if (cancelled) return;
        setResponse(debrief);
        try {
          const payload = await getDebriefOperation(props.exerciseId, props.sessionId);
          if (!cancelled) setOperation(payload);
        } catch {
          if (!cancelled) setOperation(null);
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof DebriefHttpError && error.code === 'session_not_completed') {
          setMessage('Бой ещё идёт: разбор откроется после завершения');
          return;
        }
        if (error instanceof DebriefHttpError && error.code === 'debrief_not_opened') {
          setMessage('Руководитель ещё не открыл разбор комнате. Откройте его под ролью руководителя или директора учения.');
          return;
        }
        setMessage('Разбор недоступен');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [props.exerciseId, props.sessionId]);

  const sideId = useMemo(() => {
    if (!response) return 'red';
    const team = response.debrief.sides.find(side => side.controlledBy === 'TEAM');
    return team?.sideId ?? response.debrief.sides[0]?.sideId ?? 'red';
  }, [response]);

  const openForRoom = useCallback(async () => {
    if (!props.canReadTruth || opening) return;
    setOpening(true);
    try {
      const result = await openCommandDebrief(props.exerciseId, props.sessionId);
      setResponse(prev => (prev ? { ...prev, openedAt: result.openedAt } : prev));
    } catch {
      setMessage('Не удалось открыть разбор для комнаты');
    } finally {
      setOpening(false);
    }
  }, [opening, props.canReadTruth, props.exerciseId, props.sessionId]);

  if (loading) {
    return <div className="debrief-gate">Загрузка разбора…</div>;
  }

  if (message) {
    return <div className="debrief-gate">{message}</div>;
  }

  if (!response) {
    return <div className="debrief-gate">Разбор недоступен</div>;
  }

  const showOpenButton = props.canReadTruth && response.openedAt === null;
  const openedLabel = response.openedAt
    ? `Разбор открыт комнате: ${formatOpenedAt(response.openedAt)}`
    : null;

  return (
    <div className="debrief-facilitator-shell">
      <header className="debrief-facilitator-toolbar">
        {showOpenButton ? (
          <button type="button" disabled={opening} onClick={() => void openForRoom()}>
            Открыть разбор комнате
          </button>
        ) : null}
        {!showOpenButton && openedLabel ? <p>{openedLabel}</p> : null}
      </header>
      <DebriefView response={response} operation={operation} screen="facilitator" sideId={sideId} />
    </div>
  );
}