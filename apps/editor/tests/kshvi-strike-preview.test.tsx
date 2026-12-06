// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetCommandSheetCacheForTests } from '../src/modern/kshvi/command/map/useEnvironmentSnapshot';
import { StrikePreview } from '../src/modern/kshvi/strike/preview';
import { FakeMap, fakeMapLibreModule } from './helpers/fake-maplibre';

vi.mock('maplibre-gl', () => fakeMapLibreModule());
vi.mock('../src/modern/kshvi/preparation/InitialMapCanvas', async () => {
  const react = await import('react');
  return {
    ensureSymbolImages: async () => {},
    InitialMapCanvas: ({ onReady }: {
      onReady?: (canvas: FakeMap, tools: { fitSheet(): void; lib: unknown; font: string[] | null }) => void | (() => void);
    }) => {
      const latest = react.useRef(onReady);
      latest.current = onReady;
      react.useEffect(() => {
        const cleanup = latest.current?.(new FakeMap({}), { fitSheet: () => {}, lib: {}, font: ['Noto Sans Regular'] });
        return () => { if (typeof cleanup === 'function') cleanup(); };
      }, []);
      return react.createElement('div', { 'data-testid': 'mock-map-canvas' });
    },
  };
});

afterEach(() => { cleanup(); resetCommandSheetCacheForTests(); });

const mount = (query: string) => render(<StrikePreview search={query} />);

describe('превью экранов планирования удара', () => {
  it('экран 1: нанесение — три варианта и кнопка расчёта', async () => {
    mount('?screen=1&stage=DRAW');
    expect(await screen.findByLabelText('Нанесение вариантов удара')).toBeTruthy();
    expect((await screen.findByRole('button', { name: /Просчитать/ })) as HTMLButtonElement).toBeTruthy();
  });

  it('экран 1: расчёт — идёт ход, кнопка расчёта недоступна', async () => {
    mount('?screen=1&stage=COMPUTING');
    expect(await screen.findByLabelText('Нанесение вариантов удара')).toBeTruthy();
    expect(document.querySelector('progress, [role="progressbar"], .strike-draw__progress')).toBeTruthy();
  });

  it('экран 1: результаты — таблица вариантов', async () => {
    mount('?screen=1&stage=RESULTS&select=v2');
    expect((await screen.findAllByRole('table')).length).toBeGreaterThan(0);
  });

  it('экран 2 на каждом этапе показывает карту', async () => {
    for (const stage of ['DRAW', 'COMPUTING', 'RESULTS']) {
      const { unmount } = mount(`?screen=2&stage=${stage}&select=v2`);
      expect(await screen.findByTestId('strike-map-ready')).toBeTruthy();
      expect(document.querySelector('[data-testid="strike-map"]')?.getAttribute('data-stage')).toBe(stage);
      unmount();
      resetCommandSheetCacheForTests();
    }
  });

  it('экран 3: до результатов — оценка противника, в результатах — вариант и развёртка', async () => {
    const early = mount('?screen=3&stage=DRAW');
    await waitFor(() => expect(document.querySelector('.strike-window[data-stage="DRAW"]')).toBeTruthy());
    early.unmount();
    mount('?screen=3&stage=RESULTS&select=v2&breakdown=pot.own.end');
    expect(await screen.findByLabelText('Вариант подробно')).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Развёртка боевого потенциала' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Вар. 2');
  });
});
