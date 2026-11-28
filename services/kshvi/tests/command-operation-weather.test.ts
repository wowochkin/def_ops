import { expect, it } from 'vitest';
import { toOperationWeather } from '../src/command/operation-weather';

it('погода ядра переводится в единицы модели; неизвестное остаётся null', () => {
  expect(toOperationWeather({ visibility: 15000, precipitation: 2, temperature: 10, windSpeed: 3, soilMoisture: 0.25 }, '2030-01-01T06:00:00Z'))
    .toEqual({ at: '2030-01-01T06:00:00Z', visibilityKm: 15, precipitationMmH: 2, temperatureC: 10, windMps: 3, soilMoisture: 0.25 });
  expect(toOperationWeather({ visibility: null }, 'x')).toMatchObject({ visibilityKm: null, precipitationMmH: null });
});