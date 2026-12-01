import type { CommandDebrief, OperationFact, OperationState } from '@def-ops/kshvi/command';
import { readSessionCsrf } from '../../session-csrf';

export type DebriefAudience = 'TRUTH' | 'PARTICIPANT';

export type CommandDebriefResponse = Readonly<{
  audience: DebriefAudience;
  openedAt: string | null;
  debrief: CommandDebrief;
}>;

export type DebriefOperationPayload = Readonly<{
  initial: OperationState;
  facts: readonly OperationFact[];
}>;

export class DebriefHttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'DebriefHttpError';
    this.status = status;
    this.code = code;
  }
}

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function debriefPath(exerciseId: string, sessionId: string, suffix = ''): string {
  return `/exercises/${encodeURIComponent(exerciseId)}/sessions/${encodeURIComponent(sessionId)}/command/debrief${suffix}`;
}

async function debriefRequest<T>(
  fetcher: Fetcher,
  baseUrl: string,
  csrfToken: () => string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetcher(`${baseUrl}${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      'X-Source-System': 'kshvi-command',
      'X-CSRF-Token': csrfToken(),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof data?.error?.code === 'string' ? data.error.code : 'unknown';
    const message = typeof data?.error?.message === 'string'
      ? data.error.message
      : `Запрос разбора не выполнен (${response.status})`;
    throw new DebriefHttpError(response.status, code, message);
  }
  return data as T;
}

export function getCommandDebrief(
  exerciseId: string,
  sessionId: string,
  options: Readonly<{ baseUrl?: string; fetch?: Fetcher; csrfToken?: () => string }> = {},
): Promise<CommandDebriefResponse> {
  const baseUrl = (options.baseUrl ?? '/api/kshvi').replace(/\/$/, '');
  const fetcher = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const csrfToken = options.csrfToken ?? (() => readSessionCsrf(baseUrl, true));
  return debriefRequest(fetcher, baseUrl, csrfToken, 'GET', debriefPath(exerciseId, sessionId));
}

export function getDebriefOperation(
  exerciseId: string,
  sessionId: string,
  options: Readonly<{ baseUrl?: string; fetch?: Fetcher; csrfToken?: () => string }> = {},
): Promise<DebriefOperationPayload> {
  const baseUrl = (options.baseUrl ?? '/api/kshvi').replace(/\/$/, '');
  const fetcher = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const csrfToken = options.csrfToken ?? (() => readSessionCsrf(baseUrl, true));
  return debriefRequest(fetcher, baseUrl, csrfToken, 'GET', debriefPath(exerciseId, sessionId, '/operation'));
}

export function openCommandDebrief(
  exerciseId: string,
  sessionId: string,
  options: Readonly<{ baseUrl?: string; fetch?: Fetcher; csrfToken?: () => string }> = {},
): Promise<{ openedAt: string }> {
  const baseUrl = (options.baseUrl ?? '/api/kshvi').replace(/\/$/, '');
  const fetcher = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const csrfToken = options.csrfToken ?? (() => readSessionCsrf(baseUrl, true));
  return debriefRequest(fetcher, baseUrl, csrfToken, 'POST', debriefPath(exerciseId, sessionId, '/open'));
}