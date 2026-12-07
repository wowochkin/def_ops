import { afterEach, describe, expect, it, vi } from 'vitest';
import { followRoute, handOffWindows, releaseWindows, reopenAfterHandOff, reopenPending, type CommandWindows } from '../src/modern/kshvi/command/command-windows';

const fake = (open: boolean) => ({ open: vi.fn(), isOpen: () => open, focus: vi.fn(), closeAll: vi.fn(async () => undefined) }) as unknown as CommandWindows;
const ref = { exerciseId: 'ex', sessionId: 's1', sideId: 'red' };

afterEach(() => { reopenAfterHandOff(fake(true), () => undefined); });

describe('переход между планированием и проведением', () => {
  it('раскрытые окна не закрываются: старый раздел их отдаёт, новый принимает, не раскрывая заново', () => {
    const windows = fake(true);
    handOffWindows(windows, ref);
    expect(reopenPending()).toBe(true);
    releaseWindows(windows);
    expect(windows.closeAll).not.toHaveBeenCalled();
    const open = vi.fn();
    reopenAfterHandOff(windows, open);
    expect(open).not.toHaveBeenCalled();
    expect(reopenPending()).toBe(false);
  });

  it('переданные окна успели закрыть — новый раздел раскрывает их сам', () => {
    handOffWindows(fake(true), ref);
    const open = vi.fn();
    reopenAfterHandOff(fake(false), open);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('без перехода уход из раздела закрывает окна', () => {
    const windows = fake(false);
    handOffWindows(windows, ref);
    expect(reopenPending()).toBe(false);
    releaseWindows(windows);
    expect(windows.closeAll).toHaveBeenCalled();
  });

  it('окно экрана перезагружается на адрес нового раздела и остаётся своим окном', async () => {
    const replace = vi.fn();
    const w = { location: { href: 'http://app/?expo=1&exercise=ex&session=s1&side=red&kshviScreenMode=strike', replace } } as unknown as Window;
    const stop = followRoute({ screen: 2, ...ref, mode: 'strike' }, w);
    handOffWindows(fake(true), ref);
    await vi.waitFor(() => expect(replace).toHaveBeenCalled());
    const next = new URL(replace.mock.calls[0]![0] as string);
    expect(next.searchParams.get('expo')).toBe('1');
    expect(next.searchParams.get('kshviScreenMode')).toBeNull();
    stop();
  });
});
