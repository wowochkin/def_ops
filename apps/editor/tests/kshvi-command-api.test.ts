import { describe, expect, it, vi } from 'vitest';
import { ExerciseClient } from '../src/modern/kshvi/kshvi-api';
import { jsonResponse, sideProjection } from './kshvi-command-fixtures';

describe('клиент проведения: проекция, поток и решения', () => {
  it('commandProjection просит проекцию своей стороны', async () => {
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => jsonResponse(sideProjection(7)));
    const result = await new ExerciseClient({ fetch, baseUrl: '/api/kshvi' }).commandProjection('e1', 's1', 'blue');
    expect(fetch.mock.calls[0][0]).toBe('/api/kshvi/exercises/e1/sessions/s1/command/projection?side=blue');
    expect(result.clock.tick).toBe(7);
  });

  it('commandStreamUrl — адрес SSE стороны', () => {
    expect(new ExerciseClient({ baseUrl: '/api/kshvi' }).commandStreamUrl('e1', 's1', 'blue'))
      .toBe('/api/kshvi/exercises/e1/sessions/s1/command/stream?side=blue');
  });

  it('commandDecision отправляет команду POST с CSRF', async () => {
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => jsonResponse({}));
    const client = new ExerciseClient({ fetch, baseUrl: '/api/kshvi', csrfToken: () => 'csrf-1' });
    await client.commandDecision('e1', 's1', { type: 'accept', decisionId: 'd1' });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/api/kshvi/exercises/e1/sessions/s1/command/decisions');
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify({ type: 'accept', decisionId: 'd1' }) });
    expect((init!.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-1');
  });

  it('отказ сервера — KshviHttpError со статусом', async () => {
    const fetch = vi.fn(async () => jsonResponse({ error: { message: 'Нет доступа к стороне' } }, 403));
    await expect(new ExerciseClient({ fetch }).commandProjection('e1', 's1', 'red')).rejects.toMatchObject({ status: 403 });
  });
});