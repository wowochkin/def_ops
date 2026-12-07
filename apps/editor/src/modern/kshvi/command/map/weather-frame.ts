import { weatherGrid } from '@def-ops/core';
import type { Bounds, EnvironmentWeather } from '../../../../../../../packages/kshvi/src/environment/provider';
import { weatherAtOperational } from '../../../../../../../packages/kshvi/src/environment/provider';
import { type MapWeatherField, type WeatherRaster, weatherRasters } from '../../../weather-layer';

export const WEATHER_FIELDS: readonly Readonly<{ id: MapWeatherField; label: string }>[] = [
  { id: 'precipitation', label: 'Осадки' },
  { id: 'visibility', label: 'Видимость' },
  { id: 'windSpeed', label: 'Ветер' },
  { id: 'cloud', label: 'Облачность' },
];

export const WEATHER_REFRESH_MINUTES = 30;
export const WEATHER_GRID = 9;

const HALF_HOUR_MS = 30 * 60 * 1000;

export function weatherFrameKey(nowIso: string): number {
  const ms = Date.parse(nowIso.replace(/(?:Z|[+-]\d{2}:\d{2})$/, 'Z'));
  if (!Number.isFinite(ms)) return 0;
  return Math.floor(ms / HALF_HOUR_MS);
}

export function buildWeatherRasters(
  weather: EnvironmentWeather,
  bounds: Bounds,
  nowIso: string,
  field: MapWeatherField,
): WeatherRaster[] {
  try {
    const region = { bounds: [bounds[0], bounds[1], bounds[2], bounds[3]] as [number, number, number, number], cols: WEATHER_GRID, rows: WEATHER_GRID };
    const cells = weatherGrid(region).map(([lon, lat]) => {
      const sample = weatherAtOperational(weather, { lon, lat, operationalAt: nowIso });
      return { lon, lat, state: sample.state };
    });
    return weatherRasters(region, cells, field);
  } catch {
    return [];
  }
}
/** Нарисовано ли хоть что-то: сухие осадки дают растр без единого видимого пикселя. */
export function rastersVisible(rasters: readonly WeatherRaster[]): boolean {
  return rasters.some(raster => {
    const { pixels } = raster;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! > 0) return true;
    return false;
  });
}

/** Поле погоды, которое на этот момент что-то показывает: сначала просимое, затем остальные по порядку списка. */
export function visibleWeatherField(
  weather: EnvironmentWeather,
  bounds: Bounds,
  nowIso: string,
  preferred: MapWeatherField,
): MapWeatherField {
  const order = [preferred, ...WEATHER_FIELDS.map(field => field.id).filter(id => id !== preferred)];
  for (const field of order) {
    if (rastersVisible(buildWeatherRasters(weather, bounds, nowIso, field))) return field;
  }
  return preferred;
}

/** Есть ли погода на оперативный момент (по центру района): без неё слой пуст, и об этом надо сказать, а не молчать. */
export function weatherCovers(weather: EnvironmentWeather, bounds: Bounds, nowIso: string): boolean {
  try {
    const sample = weatherAtOperational(weather, { lon: (bounds[0] + bounds[2]) / 2, lat: (bounds[1] + bounds[3]) / 2, operationalAt: nowIso });
    return sample.quality.status !== 'NO_DATA';
  } catch {
    return false;
  }
}
