import { describe, expect, it } from 'vitest';
import type { MapMarker } from '../../../packages/kshvi/src/scenario/initial-map';
import { isStrikeSign } from '../src/modern/kshvi/command/map/sheet-index';

const marker = (kind: string, symbolId: string): MapMarker => ({ kind, symbol: { id: symbolId } } as unknown as MapMarker);

describe('знаки задач и ударов листа', () => {
  it('задачи листа (стрела наступления, ближайшая задача, огневой удар) — знаки удара; плашка соединения и войска — нет', () => {
    expect(isStrikeSign(marker('TASK', 'source-49-1'))).toBe(true);
    expect(isStrikeSign(marker('TASK', 'source-46-1'))).toBe(true);
    expect(isStrikeSign(marker('TASK', 'source-148-2'))).toBe(true);
    expect(isStrikeSign(marker('TASK', 'staff-banner-front'))).toBe(false);
    expect(isStrikeSign(marker('FORCE', 'source-16-1'))).toBe(false);
  });
});
