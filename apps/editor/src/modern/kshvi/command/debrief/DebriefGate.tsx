import { useEffect, useState, type JSX } from 'react';
import type { CommandBus } from '../command-bus';
import type { ScreenNumber } from '../room-types';
import type { KshviClient } from '../../kshvi-api';
import {
  DebriefHttpError,
  getCommandDebrief,
  getDebriefOperation,
  type CommandDebriefResponse,
  type DebriefOperationPayload,
} from './debrief-client';
import { DebriefView, type DebriefScreen } from './DebriefView';
import './debrief.css';

export function DebriefGate(props: Readonly<{
  exerciseId: string;
  sessionId: string;
  screen: 1 | 2 | 3;
  sideId: string;
  client?: KshviClient;
  bus?: CommandBus;
}>): JSX.Element {
  const [response, setResponse] = useState<CommandDebriefResponse | null>(null);
  const [operation, setOperation] = useState<DebriefOperationPayload | null>(null);
  const [message, setMessage] = useState<string | null>(null);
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
        if (props.screen === 2) {
          try {
            const payload = await getDebriefOperation(props.exerciseId, props.sessionId);
            if (!cancelled) setOperation(payload);
          } catch {
            if (!cancelled) setOperation(null);
          }
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof DebriefHttpError) {
          if (error.code === 'debrief_not_opened') {
            setMessage('Руководитель откроет разбор для комнаты');
            return;
          }
          if (error.code === 'session_not_completed') {
            setMessage('Бой ещё идёт');
            return;
          }
        }
        setMessage('Разбор недоступен');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [props.exerciseId, props.screen, props.sessionId]);

  if (loading) {
    return <div className="debrief-gate">Загрузка разбора…</div>;
  }

  if (message) {
    return <div className="debrief-gate">{message}</div>;
  }

  if (!response) {
    return <div className="debrief-gate">Разбор недоступен</div>;
  }

  return (
    <DebriefView
      response={response}
      operation={operation}
      screen={props.screen as ScreenNumber}
      sideId={props.sideId}
      exerciseId={props.exerciseId}
      client={props.client}
      bus={props.bus}
    />
  );
}