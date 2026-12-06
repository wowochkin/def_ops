import { describe, expect, it, vi } from 'vitest';
import { ExerciseClient, type PlanningEvent } from '../src/modern/kshvi/kshvi-api';
import { jsonResponse } from './kshvi-command-fixtures';

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const view = { record: { phase: 'PLANNING', results: [] }, issues: [], enemy: { sideIds: [], potential: { low: 0, mid: 0, high: 0 }, confidence: 0 } };

function streamed(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) { for (const chunk of chunks) controller.enqueue(encoder.encode(chunk)); controller.close(); },
  }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

describe('клиент планирования удара', () => {
  it('start/get/arrows/accept: адреса, методы, тела и CSRF', async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(view));
    const client = new ExerciseClient({ fetch, baseUrl: '/api/kshvi', csrfToken: () => 'csrf-1' });
    await client.planningStart('e1', 'blue');
    await client.planningGet('e1', 's 1');
    const arrows = [{ id: 'v1', label: 'Вариант 1', points: [[30, 50], [30.1, 50]] as [number, number][] }];
    await client.planningSaveArrows('e1', 's1', arrows);
    await client.planningAccept('e1', 's1', 'v1');
    const calls = fetch.mock.calls.map(([url, init]) => [url, init!.method, init!.body]);
    expect(calls).toEqual([
      ['/api/kshvi/planning/start', 'POST', JSON.stringify({ exerciseId: 'e1', sideId: 'blue' })],
      ['/api/kshvi/exercises/e1/sessions/s%201/planning', 'GET', undefined],
      ['/api/kshvi/exercises/e1/sessions/s1/planning/arrows', 'PUT', JSON.stringify({ arrows })],
      ['/api/kshvi/exercises/e1/sessions/s1/planning/accept', 'POST', JSON.stringify({ arrowId: 'v1' })],
    ]);
    for (const [, init] of fetch.mock.calls) expect((init!.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-1');
  });

  it('planningIntent и commandPotential: адреса и методы чтения', async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse({}));
    const client = new ExerciseClient({ fetch, baseUrl: '/api/kshvi', csrfToken: () => 'csrf-3' });
    await client.planningIntent('e1', 's 1');
    await client.commandPotential('e1', 's1', 'blue');
    expect(fetch.mock.calls.map(([url, init]) => [url, init!.method])).toEqual([
      ['/api/kshvi/exercises/e1/sessions/s%201/planning/intent', 'GET'],
      ['/api/kshvi/exercises/e1/sessions/s1/command/potential?side=blue', 'GET'],
    ]);
  });

  it('compute разбирает поток, склеенный из частей посреди события, и отдаёт итог', async () => {
    const text = frame('progress', { arrowId: 'v1', hour: 1 }) + frame('variant', { arrowId: 'v1', result: {} })
      + frame('failed', { arrowId: 'v2', reason: 'сбой' }) + frame('done', view);
    const cut = [7, 40, text.indexOf('event: failed') + 5, text.length - 3];
    const chunks = [text.slice(0, cut[0]!), text.slice(cut[0]!, cut[1]!), text.slice(cut[1]!, cut[2]!), text.slice(cut[2]!, cut[3]!), text.slice(cut[3]!)];
    const fetch = vi.fn<Fetch>(async () => streamed(chunks));
    const seen: PlanningEvent['event'][] = [];
    const result = await new ExerciseClient({ fetch, baseUrl: '/api/kshvi', csrfToken: () => 'csrf-2' })
      .planningCompute('e1', 's1', event => seen.push(event.event));
    expect(seen).toEqual(['progress', 'variant', 'failed', 'done']);
    expect(result).toEqual(view);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/api/kshvi/exercises/e1/sessions/s1/planning/compute');
    expect(init).toMatchObject({ method: 'POST' });
    expect((init!.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-2');
  });

  it('compute: ошибка до потока — KshviHttpError, событие error — исключение, обрыв без done — исключение, сигнал передаётся', async () => {
    const refuse = vi.fn<Fetch>(async () => jsonResponse({ error: { code: 'variant_count', message: 'Нужно от 2 до 4 вариантов' } }, 422));
    await expect(new ExerciseClient({ fetch: refuse }).planningCompute('e', 's')).rejects.toMatchObject({ status: 422, code: 'variant_count' });

    const failing = vi.fn<Fetch>(async () => streamed([frame('progress', {}), frame('error', { code: 'compute_superseded', message: 'Расчёт отменён' })]));
    await expect(new ExerciseClient({ fetch: failing }).planningCompute('e', 's')).rejects.toMatchObject({ code: 'compute_superseded', message: 'Расчёт отменён' });

    const cutOff = vi.fn<Fetch>(async () => streamed([frame('progress', {})]));
    await expect(new ExerciseClient({ fetch: cutOff }).planningCompute('e', 's')).rejects.toMatchObject({ status: 502 });

    const controller = new AbortController();
    const withSignal = vi.fn<Fetch>(async () => streamed([frame('done', view)]));
    await new ExerciseClient({ fetch: withSignal }).planningCompute('e', 's', undefined, controller.signal);
    expect(withSignal.mock.calls[0]![1]!.signal).toBe(controller.signal);
  });
});
