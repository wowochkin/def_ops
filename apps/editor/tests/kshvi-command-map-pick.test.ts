import { expect, it } from 'vitest';
import type { CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import {
  addPickPoint,
  finishPick,
  pickHint,
  pickPreviewFeatures,
  removeLastPoint,
  startPick,
} from '../src/modern/kshvi/command/map/pick-session';
import { STAFF_AREA_LABELS } from '@def-ops/kshvi/command';

const bounds = [30, 50, 32, 52] as const;

it('точка завершается первым кликом', () => {
  const r = addPickPoint(startPick('r1', 'POINT'), [31, 51], bounds);
  expect(r.geometry).toEqual({ kind: 'POINT', coordinates: [[31, 51]] });
});

it('район копит точки и отдаётся кольцом без повтора первой', () => {
  let s = startPick('r1', 'AREA');
  for (const p of [[30.5, 50.5], [31.5, 50.5], [31, 51.5]] as const) s = addPickPoint(s, p, bounds).state;
  expect(addPickPoint(s, [31, 51], bounds).geometry).toBeNull();
  expect(finishPick(s)).toEqual({ kind: 'AREA', coordinates: [[30.5, 50.5], [31.5, 50.5], [31, 51.5]] });
});

it('рубеж и маршрут не завершаются раньше двух точек', () => {
  for (const kind of ['LINE', 'ROUTE'] as const) {
    let s = addPickPoint(startPick('r', kind), [31, 51], bounds).state;
    expect(finishPick(s)).toBeNull();
    s = addPickPoint(s, [31.2, 51.1], bounds).state;
    expect(finishPick(s)).toEqual({ kind, coordinates: [[31, 51], [31.2, 51.1]] });
  }
});

it('клик вне рамки листа и повтор той же точки игнорируются', () => {
  let s = startPick('r', 'ROUTE');
  expect(addPickPoint(s, [40, 51], bounds).state).toBe(s);
  s = addPickPoint(s, [31, 51], bounds).state;
  expect(addPickPoint(s, [31, 51], bounds).state).toBe(s);
});

it('Backspace убирает последнюю точку и не уходит ниже нуля', () => {
  let s = addPickPoint(startPick('r', 'ROUTE'), [31, 51], bounds).state;
  expect(removeLastPoint(removeLastPoint(s)).points).toEqual([]);
});

it('подсказка называет область и клавиши; предпросмотр замкнут для района и тянется к курсору', () => {
  expect(pickHint(startPick('r', 'AREA'), 'FIRES')).toBe(
    `${STAFF_AREA_LABELS.FIRES}: щёлкните цель на карте — район 5 км вокруг точки; три и больше точек — свой контур`);
  const one = addPickPoint(startPick('r', 'AREA'), [30.5, 50.5], bounds).state;
  const circle = finishPick(one)!;
  expect(circle.kind).toBe('AREA');
  expect(circle.coordinates).toHaveLength(16);
  expect(Math.abs(circle.coordinates[0]![1] - 50.5) * 111.32).toBeCloseTo(5, 1);
  const s = addPickPoint(addPickPoint(startPick('r', 'AREA'), [30.5, 50.5], bounds).state, [31, 50.5], bounds).state;
  const fc = pickPreviewFeatures(s, [31, 51]);
  expect(fc.features.some(f => f.geometry.type === 'Point')).toBe(true);
  expect(fc.features.some(f => f.properties!.kind === 'rubber-band')).toBe(true);
  expect(pickPreviewFeatures(null, null).features).toEqual([]);
});

it('шина умеет сообщить об отказе от указания', () => {
  const msg = { type: 'pickCancelled', requestId: 'r1' } satisfies CommandBusMsg;
  expect(msg.requestId).toBe('r1');
});