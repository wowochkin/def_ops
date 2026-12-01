import { isMajorEvent, type SideProjection } from '@def-ops/kshvi/command';

export type CommandCueKind =
  | 'NEW_EVENT'
  | 'DEADLINE_APPROACHING'
  | 'IRREVERSIBLE'
  | 'COMMS_LOST'
  | 'MAJOR_EVENT';

export const COMMAND_CUE_LABELS: Record<CommandCueKind, string> = {
  NEW_EVENT: 'Новое событие',
  DEADLINE_APPROACHING: 'Срок истекает',
  IRREVERSIBLE: 'Необратимо',
  COMMS_LOST: 'Связь потеряна',
  MAJOR_EVENT: 'Событие большого размера',
};

export const CUE_PRIORITY: readonly CommandCueKind[] = [
  'MAJOR_EVENT',
  'IRREVERSIBLE',
  'COMMS_LOST',
  'DEADLINE_APPROACHING',
  'NEW_EVENT',
] as const;

export type CueStep = Readonly<{
  freqHz: number;
  ms: number;
  type: OscillatorType;
  gain: number;
}>;

export type CueSpec = Readonly<{
  steps: readonly CueStep[];
  gapMs: number;
}>;

export type ProjectionCommandCue = Readonly<{ kind: CommandCueKind; refId: string }>;

function minutesUntil(iso: string, now: string): number {
  return (Date.parse(iso) - Date.parse(now)) / 60_000;
}

function crossingDeadline(
  deadlineAt: string,
  prevNow: string,
  nextNow: string,
  thresholdMinutes: number,
): boolean {
  const before = minutesUntil(deadlineAt, prevNow);
  const after = minutesUntil(deadlineAt, nextNow);
  return before > thresholdMinutes && after <= thresholdMinutes;
}

export const CUE_SPECS: Record<CommandCueKind, CueSpec> = {
  MAJOR_EVENT: {
    gapMs: 40,
    steps: [
      { freqHz: 880, ms: 120, type: 'sine', gain: 0.22 },
      { freqHz: 660, ms: 120, type: 'sine', gain: 0.2 },
      { freqHz: 520, ms: 140, type: 'triangle', gain: 0.18 },
    ],
  },
  IRREVERSIBLE: {
    gapMs: 30,
    steps: [
      { freqHz: 420, ms: 180, type: 'sawtooth', gain: 0.16 },
      { freqHz: 380, ms: 160, type: 'sawtooth', gain: 0.14 },
    ],
  },
  COMMS_LOST: {
    gapMs: 50,
    steps: [
      { freqHz: 340, ms: 90, type: 'square', gain: 0.12 },
      { freqHz: 300, ms: 90, type: 'square', gain: 0.1 },
      { freqHz: 340, ms: 90, type: 'square', gain: 0.1 },
    ],
  },
  DEADLINE_APPROACHING: {
    gapMs: 60,
    steps: [
      { freqHz: 740, ms: 100, type: 'sine', gain: 0.18 },
      { freqHz: 740, ms: 100, type: 'sine', gain: 0.16 },
    ],
  },
  NEW_EVENT: {
    gapMs: 0,
    steps: [{ freqHz: 560, ms: 160, type: 'sine', gain: 0.15 }],
  },
};

export const LEGACY_CUE_SPECS: Record<
  'SECTION_NEW' | 'DEADLINE_SOON' | 'PROPOSAL_ARRIVED' | 'CONFLICT_FOUND' | 'DECISION_FAILED',
  CueSpec
> = {
  SECTION_NEW: {
    gapMs: 35,
    steps: [
      { freqHz: 620, ms: 80, type: 'sine', gain: 0.14 },
      { freqHz: 780, ms: 90, type: 'sine', gain: 0.14 },
    ],
  },
  DEADLINE_SOON: {
    gapMs: 45,
    steps: [
      { freqHz: 900, ms: 70, type: 'triangle', gain: 0.13 },
      { freqHz: 1050, ms: 70, type: 'triangle', gain: 0.12 },
    ],
  },
  PROPOSAL_ARRIVED: {
    gapMs: 40,
    steps: [
      { freqHz: 480, ms: 100, type: 'sine', gain: 0.13 },
      { freqHz: 640, ms: 110, type: 'sine', gain: 0.12 },
    ],
  },
  CONFLICT_FOUND: {
    gapMs: 25,
    steps: [
      { freqHz: 380, ms: 85, type: 'square', gain: 0.11 },
      { freqHz: 460, ms: 85, type: 'square', gain: 0.11 },
      { freqHz: 540, ms: 85, type: 'square', gain: 0.1 },
    ],
  },
  DECISION_FAILED: {
    gapMs: 0,
    steps: [{ freqHz: 320, ms: 200, type: 'sawtooth', gain: 0.12 }],
  },
};

export function cuesFromProjectionDelta(
  prev: SideProjection | null,
  next: SideProjection,
): readonly ProjectionCommandCue[] {
  if (prev === null) return [];

  const cues: ProjectionCommandCue[] = [];
  const prevEventIds = new Set(prev.events.map((event) => event.id));
  for (const event of next.events) {
    if (prevEventIds.has(event.id)) continue;
    cues.push({
      kind: isMajorEvent(event) ? 'MAJOR_EVENT' : 'NEW_EVENT',
      refId: event.id,
    });
  }

  const deadlineThreshold = next.clock.tempo;
  const irreversibleThreshold = next.clock.tempo / 2;
  const prevSections = Object.fromEntries(prev.sections.map((section) => [section.id, section]));

  for (const section of next.sections) {
    if (section.status !== 'OPEN') continue;
    const before = prevSections[section.id];
    if (before === undefined || before.status !== 'OPEN') continue;

    if (section.deadlineAt !== null) {
      if (
        crossingDeadline(section.deadlineAt, prev.clock.now, next.clock.now, deadlineThreshold)
      ) {
        cues.push({ kind: 'DEADLINE_APPROACHING', refId: section.id });
      }
    }

    if (section.irreversibleAt !== null) {
      if (
        crossingDeadline(
          section.irreversibleAt,
          prev.clock.now,
          next.clock.now,
          irreversibleThreshold,
        )
      ) {
        cues.push({ kind: 'IRREVERSIBLE', refId: section.id });
      }
    }
  }

  const prevUnits = Object.fromEntries(prev.ownUnits.map((unit) => [unit.id, unit]));
  for (const unit of next.ownUnits) {
    const before = prevUnits[unit.id];
    if (before === undefined) continue;
    if (before.comms !== 'LOST' && unit.comms === 'LOST') {
      cues.push({ kind: 'COMMS_LOST', refId: unit.id });
    }
  }

  return cues;
}