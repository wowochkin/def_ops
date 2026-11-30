import type { SideProjection } from '@def-ops/kshvi/command';

const START_AT = '2030-01-01T00:00:00Z';

function clockAt(tick: number): SideProjection['clock'] {
  const now = new Date(Date.parse(START_AT) + tick * 60_000).toISOString();
  return {
    startAt: START_AT,
    now,
    endAt: '2030-01-01T12:00:00Z',
    tempo: 1,
    tick,
    nextCheckpointAt: START_AT,
    checkpointIndex: 0,
  };
}

export function sideProjection(tick = 0, over: Partial<SideProjection> = {}): SideProjection {
  return {
    sessionId: 's1',
    sideId: 'blue',
    mode: 'TEAM_VS_COMPUTER',
    status: 'RUNNING',
    clock: clockAt(tick),
    ownUnits: [],
    contacts: [],
    terrain: { zones: [] },
    sky: { areas: [] },
    reports: [],
    events: [],
    sections: [],
    decisions: [],
    areaBounds: [],
    indicators: [],
    plan: [],
    objectives: [],
    directions: [],
    checkpoint: null,
    morale: {
      summary: {
        side: { value: null, knownShare: null, unknownUnitIds: [], lowUnitCount: 0, criticalUnitCount: 0 },
        atCheckpoint: null,
        directions: {},
      },
      units: [],
    },
    ...over,
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}