import { REGIONAL_CLIMATE_PROFILE } from './weather-climate-profile';
import type { WeatherScenario } from './weather';

/** Пресет «ночь, туман и осадки» раздела «Карта и погода». */
export function mapWeatherNightFogRainPreset(startAt: string, durationHours = 24 * 10): WeatherScenario {
  return {
    version: 1,
    algorithmVersion: 2,
    climateProfileId: REGIONAL_CLIMATE_PROFILE.id,
    climateProfileSha256: REGIONAL_CLIMATE_PROFILE.sha256,
    seed: 42,
    start: startAt,
    durationHours,
    temperature: 2,
    humidity: 88,
    pressure: 1010,
    windSpeed: 3,
    windDirection: 200,
    cloud: 95,
    precipitation: 2.5,
    variability: 0.4,
    transitionHours: 3,
    visibility: 700,
    snowDepth: 0,
    soilTemperature: -1,
    soilMoisture: 0.35,
    rain: { mode: 'background' },
    keyframes: [{ hour: 4, values: { precipitation: 4, visibility: 500, cloud: 100 } }],
  };
}