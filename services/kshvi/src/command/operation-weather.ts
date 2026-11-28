import type { OperationWeather } from '@def-ops/kshvi/command';

function readNumber(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return Number.isFinite(value) ? value : null;
}

export function toOperationWeather(state: Readonly<Record<string, number | null | undefined>>, at: string): OperationWeather {
  const visibilityM = readNumber(state.visibility);
  return {
    at,
    temperatureC: readNumber(state.temperature),
    windMps: readNumber(state.windSpeed),
    precipitationMmH: readNumber(state.precipitation),
    visibilityKm: visibilityM === null ? null : visibilityM / 1000,
    soilMoisture: readNumber(state.soilMoisture),
  };
}