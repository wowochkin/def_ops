import { describe, expect, it, vi } from 'vitest';
import { createInitialSituationMap } from '../../../packages/kshvi/src/scenario/initial-map';
import { ExerciseClient } from '../src/modern/kshvi/kshvi-api';
import { jsonResponse } from './kshvi-command-fixtures';

const sheetFixture = createInitialSituationMap({
  id: 'sheet-fixture',
  revision: 1,
  environment: { snapshotId: 'env', manifestSha256: 'a'.repeat(64), bounds: [29.5, 49.5, 30.5, 50.5] },
  initialOperationalAt: '2030-01-01T06:00:00Z',
  timeZone: 'UTC',
  weatherFrameRef: 'w',
  terrainStateRef: 't',
  symbolSet: { id: 'sym', revision: 1, sha256: 'b'.repeat(64) },
  attribution: [],
});

describe('клиент проведения: лист стороны', () => {
  it('getCommandSheet вызывает маршрут листа и возвращает карту', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return jsonResponse(sheetFixture);
    });
    const client = new ExerciseClient({ fetch: fetcher, baseUrl: '/api/kshvi' });
    await expect(client.getCommandSheet('e1', 's1', 'blue')).resolves.toEqual(sheetFixture);
    expect(fetcher.mock.calls[0]![0]).toBe('/api/kshvi/exercises/e1/sessions/s1/command/sheet?side=blue');
  });
});