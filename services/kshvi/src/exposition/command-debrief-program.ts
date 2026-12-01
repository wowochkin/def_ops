import type { CommandDebrief, DebriefCause, PlanFactRow, TurningPoint } from '../../../../packages/kshvi/src/command/debrief/types';
import type { createExpositionProgram } from '../../../../packages/kshvi/src/exposition/exposition-program';

const COMMAND_CLOCK_TEMPO = 24;
const PLAYBACK_TEMPO = 1;
const MIN_CHAPTER_MS = 1_000;

type ChapterDraft = {
  id: string;
  title: string;
  startMs: number;
  sideId: string;
  order: number;
};

function debriefAtMs(debrief: CommandDebrief, at: string): number {
  return Math.round((Date.parse(at) - Date.parse(debrief.startAt)) / COMMAND_CLOCK_TEMPO);
}

function firstCauseText(causes: readonly DebriefCause[]): string {
  return causes[0]?.text ?? '';
}

function frameFromTurningPoint(sideId: string, index: number, point: TurningPoint, debrief: CommandDebrief) {
  return {
    id: `frame-tp-${sideId}-${index}`,
    atMs: debriefAtMs(debrief, point.at),
    title: `${point.title} ${point.unit}`,
    caption: firstCauseText(point.causes),
  };
}

function frameFromBrokenRow(sideId: string, index: number, row: PlanFactRow, debrief: CommandDebrief) {
  return {
    id: `frame-broken-${sideId}-${index}`,
    atMs: debriefAtMs(debrief, row.at),
    title: `${row.title} ${row.unit}`,
    caption: firstCauseText(row.causes),
  };
}

export function commandDebriefProgram(
  debrief: CommandDebrief,
  archiveId: string,
  title: string,
): Parameters<typeof createExpositionProgram>[0] {
  const chapterDrafts: ChapterDraft[] = [];
  let order = 0;
  for (const side of debrief.sides) {
    side.timeline.forEach((entry, index) => {
      chapterDrafts.push({
        id: `chapter-${side.sideId}-${index}`,
        title: entry.kind === 'END' ? 'После последней точки' : `Контрольная точка ${entry.index}`,
        startMs: debriefAtMs(debrief, entry.at),
        sideId: side.sideId,
        order,
      });
      order += 1;
    });
  }
  chapterDrafts.sort((left, right) => left.startMs - right.startMs || left.order - right.order);
  let previousStart = -1;
  for (const chapter of chapterDrafts) {
    if (chapter.startMs <= previousStart) {
      chapter.startMs = previousStart + 1;
      chapter.title = `${chapter.title} · сторона ${chapter.sideId}`;
    }
    previousStart = chapter.startMs;
  }

  const chapters = chapterDrafts.map((chapter, index) => {
    const nextStart = chapterDrafts[index + 1]?.startMs;
    const endMs = nextStart !== undefined && nextStart > chapter.startMs
      ? nextStart
      : chapter.startMs + MIN_CHAPTER_MS;
    return {
      id: chapter.id,
      title: chapter.title,
      startMs: chapter.startMs,
      endMs,
      frameIds: [] as string[],
      pauseAfterMs: 0,
    };
  });

  const frames = debrief.sides.flatMap(side => [
    ...side.turningPoints.map((point, index) => frameFromTurningPoint(side.sideId, index, point, debrief)),
    ...side.planFact.rows
      .map((row, index) => (row.broken === true ? frameFromBrokenRow(side.sideId, index, row, debrief) : null))
      .filter((item): item is NonNullable<typeof item> => item !== null),
  ]).sort((left, right) => left.atMs - right.atMs);

  for (const frame of frames) {
    let host = chapters[0]!;
    for (const chapter of chapters) {
      if (frame.atMs >= chapter.startMs) host = chapter;
    }
    host.frameIds.push(frame.id);
  }

  const planFact = debrief.sides.flatMap(side =>
    side.planFact.rows.map((row, index) => ({
      id: `plan-fact-${side.sideId}-${index}`,
      atMs: debriefAtMs(debrief, row.at),
      plan: `план ${row.planned} ${row.unit}`,
      fact: row.actual === null ? 'факт неизвестен' : `факт ${row.actual} ${row.unit}`,
    })),
  );

  return {
    id: `program-${archiveId}`,
    title,
    chapters,
    frames,
    cameraRoute: { keyframes: [{ id: `camera-${archiveId}`, atMs: 0, center: [30, 50] as [number, number], zoom: 6, heading: 0 }] },
    layers: ['weather', 'terrain', 'logistics', 'modern-symbols'],
    tempo: PLAYBACK_TEMPO,
    pauseMs: 0,
    captions: [{ id: `caption-${archiveId}`, atMs: 0, text: title }],
    explanations: [],
    branches: [],
    allowedCheckpointIds: debrief.checkpoints.map((checkpoint, index) =>
      `checkpoint-${checkpoint.index ?? index}`),
    planFact,
  };
}