import { distanceKm as geoDistanceKm } from '@def-ops/kshvi/command';
import type { LonLat } from '@def-ops/kshvi/command';

export const MOTION_SNAP_KM = 80;
export const MIN_SEGMENT_MS = 200;
export const MAX_SEGMENT_MS = 5000;

export { distanceKm } from '@def-ops/kshvi/command';

export type MotionTrack = Readonly<{
  from: LonLat;
  to: LonLat;
  startMs: number;
  durationMs: number;
  frozen: boolean;
}>;

export type MotionBook = Readonly<Record<string, MotionTrack>>;

export type AreaTrack = Readonly<{
  from: readonly LonLat[];
  to: readonly LonLat[];
  startMs: number;
  durationMs: number;
}>;

export type AreaBook = Readonly<Record<string, AreaTrack>>;

function sameLonLat(a: LonLat, b: LonLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function lerpLonLat(a: LonLat, b: LonLat, t: number): LonLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function clampDuration(ms: number): number {
  return Math.min(MAX_SEGMENT_MS, Math.max(MIN_SEGMENT_MS, ms));
}

function motionProgress(track: MotionTrack, nowMs: number): number {
  if (track.durationMs <= 0) return 1;
  return Math.min(1, Math.max(0, (nowMs - track.startMs) / track.durationMs));
}

export function positionAt(track: MotionTrack, nowMs: number): LonLat {
  if (track.frozen) return track.from;
  const t = motionProgress(track, nowMs);
  return lerpLonLat(track.from, track.to, t);
}

export function sampleBook(book: MotionBook, nowMs: number): Readonly<Record<string, LonLat>> {
  const out: Record<string, LonLat> = {};
  for (const [id, track] of Object.entries(book)) {
    out[id] = positionAt(track, nowMs);
  }
  return out;
}

function sameRing(a: readonly LonLat[], b: readonly LonLat[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((point, i) => sameLonLat(point, b[i]!));
}

export function interpolateRing(
  from: readonly LonLat[],
  to: readonly LonLat[],
  t: number,
): readonly LonLat[] {
  if (from.length !== to.length) return to;
  return from.map((point, i) => lerpLonLat(point, to[i]!, t));
}

function ringAt(track: AreaTrack, nowMs: number): readonly LonLat[] {
  const progress =
    track.durationMs <= 0 ? 1 : Math.min(1, Math.max(0, (nowMs - track.startMs) / track.durationMs));
  return interpolateRing(track.from, track.to, progress);
}

export function sampleAreas(book: AreaBook, nowMs: number): Readonly<Record<string, readonly LonLat[]>> {
  const out: Record<string, readonly LonLat[]> = {};
  for (const [id, track] of Object.entries(book)) {
    out[id] = ringAt(track, nowMs);
  }
  return out;
}

export function retarget(
  book: MotionBook,
  units: readonly Pick<{ id: string; position: LonLat; comms: string }, 'id' | 'position' | 'comms'>[],
  nowMs: number,
): MotionBook {
  const next: Record<string, MotionTrack> = {};
  let unchanged = true;

  for (const unit of units) {
    const prev = book[unit.id];
    const target = unit.position;

    if (!prev) {
      unchanged = false;
      next[unit.id] = {
        from: target,
        to: target,
        startMs: nowMs,
        durationMs: 0,
        frozen: unit.comms === 'LOST',
      };
      continue;
    }

    if (sameLonLat(target, prev.to) && prev.frozen === (unit.comms === 'LOST')) {
      next[unit.id] = prev;
      continue;
    }

    unchanged = false;
    const shown = positionAt(prev, nowMs);

    if (unit.comms === 'LOST') {
      next[unit.id] = {
        from: shown,
        to: shown,
        startMs: nowMs,
        durationMs: 0,
        frozen: true,
      };
      continue;
    }

    if (sameLonLat(target, prev.to) && !prev.frozen) {
      next[unit.id] = prev;
      unchanged = true;
      continue;
    }

    if (geoDistanceKm(shown, target) > MOTION_SNAP_KM) {
      next[unit.id] = {
        from: target,
        to: target,
        startMs: nowMs,
        durationMs: 0,
        frozen: false,
      };
      continue;
    }

    next[unit.id] = {
      from: shown,
      to: target,
      startMs: nowMs,
      durationMs: clampDuration(nowMs - prev.startMs),
      frozen: false,
    };
  }

  if (unchanged && Object.keys(next).length === Object.keys(book).length) {
    for (const id of Object.keys(book)) {
      if (!(id in next)) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return book;
  }

  return next;
}

export function retargetAreas(
  book: AreaBook,
  areas: readonly Readonly<{ id: string; ring: readonly LonLat[] }>[],
  nowMs: number,
): AreaBook {
  const next: Record<string, AreaTrack> = {};
  let unchanged = true;

  for (const area of areas) {
    const prev = book[area.id];
    const target = area.ring;

    if (!prev) {
      unchanged = false;
      next[area.id] = { from: target, to: target, startMs: nowMs, durationMs: 0 };
      continue;
    }

    if (sameRing(target, prev.to)) {
      next[area.id] = prev;
      continue;
    }

    unchanged = false;
    const shown = ringAt(prev, nowMs);
    next[area.id] = {
      from: shown,
      to: target,
      startMs: nowMs,
      durationMs: clampDuration(nowMs - prev.startMs),
    };
  }

  if (unchanged && Object.keys(next).length === Object.keys(book).length) {
    for (const id of Object.keys(book)) {
      if (!(id in next)) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return book;
  }

  return next;
}