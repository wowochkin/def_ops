import { describe, expect, it, vi } from 'vitest';
import type { EnvironmentWeather } from '../../../packages/kshvi/src/environment/provider';
import { ensureRelief, toggleTilt, TILT_PITCH } from '../src/modern/kshvi/command/map/relief';
import { rastersVisible, visibleWeatherField } from '../src/modern/kshvi/command/map/weather-frame';
import { FakeMap } from './helpers/fake-maplibre';

const bounds = [33.9, 49.3, 38.4, 52.0] as const;
const NOW = '2022-09-07T12:00:00.000Z';

function scenario(precipitation: number): EnvironmentWeather {
  return {
    mode: 'scenario', contentRef: null, sourceId: 't', attribution: '', license: '',
    scenario: {
      version: 1, seed: 42, start: '2022-09-01T00:00:00Z', temperature: 15, humidity: 70, pressure: 1013,
      windSpeed: 6, windDirection: 180, cloud: 40, precipitation, variability: 0, transitionHours: 3, durationHours: 720,
    },
  } as unknown as EnvironmentWeather;
}

describe('слой погоды на экране 2', () => {
  it('пустой растр осадков не считается нарисованным', () => {
    const pixels = new Uint8ClampedArray(4 * 4 * 4);
    expect(rastersVisible([{ size: 4, pixels, coordinates: [[0, 0], [0, 0], [0, 0], [0, 0]] }])).toBe(false);
    pixels[7] = 200;
    expect(rastersVisible([{ size: 4, pixels, coordinates: [[0, 0], [0, 0], [0, 0], [0, 0]] }])).toBe(true);
  });

  it('в сухую погоду выбирает другое поле, а не пустые осадки', () => {
    const field = visibleWeatherField(scenario(0), bounds as never, NOW, 'precipitation');
    expect(field).not.toBe('precipitation');
  });
});

describe('наклон карты и рельеф', () => {
  it('без модели высот рельеф не включается', () => {
    const map = new FakeMap({});
    expect(ensureRelief(map as never)).toBe(false);
    expect(map.setTerrain).not.toHaveBeenCalled();
  });

  it('с моделью высот наклон включает рельеф и поднимает угол, повторное нажатие возвращает плоскую карту', () => {
    const map = new FakeMap({}) as FakeMap & { easeTo: ReturnType<typeof vi.fn> };
    map.easeTo = vi.fn((options: { pitch?: number }) => { if (options.pitch !== undefined) map.pitch = options.pitch; });
    map.styleSources = { dem: { type: 'raster-dem' } };
    map.addSource = vi.fn();
    expect(toggleTilt(map as never)).toBe(true);
    expect(map.setTerrain).toHaveBeenCalledTimes(1);
    expect(map.easeTo).toHaveBeenLastCalledWith({ pitch: TILT_PITCH, duration: 450 });
    expect(toggleTilt(map as never)).toBe(false);
    expect(map.easeTo).toHaveBeenLastCalledWith({ pitch: 0, duration: 450 });
  });
});
