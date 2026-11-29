import type { LonLat } from '../operation/types';
import { MODERN_WAR } from './coefficients';

const DEG = Math.PI / 180;
const DECLINATION_AMPLITUDE_DEG = 23.44;

function dayOfYear(at: string): number {
  const start = Date.UTC(new Date(at).getUTCFullYear(), 0, 0);
  const ms = Date.parse(at) - start;
  return Math.floor(ms / 86_400_000);
}

function utcHoursDecimal(at: string): number {
  const d = new Date(at);
  return d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600 + d.getUTCMilliseconds() / 3_600_000;
}

/** Учебное приближение: без уравнения времени и рефракции. */
export function solarElevationDeg(position: LonLat, at: string): number {
  const [lon, lat] = position;
  const φ = lat * DEG;
  const δ = DECLINATION_AMPLITUDE_DEG * Math.sin((2 * Math.PI * (dayOfYear(at) - 81)) / 365) * DEG;
  const lstHours = utcHoursDecimal(at) + lon / 15;
  const H = (lstHours - 12) * 15 * DEG;
  const sinH = Math.sin(φ) * Math.sin(δ) + Math.cos(φ) * Math.cos(δ) * Math.cos(H);
  return Math.asin(Math.max(-1, Math.min(1, sinH))) / DEG;
}

export function isNightAt(position: LonLat, at: string): boolean {
  return solarElevationDeg(position, at) < MODERN_WAR.night.sunElevationDeg;
}

export type DroneWeatherSample = Readonly<{
  windSpeed: number | null;
  precipitation: number | null;
  visibility: number | null;
}>;

export function droneWeatherGrounded(weather: DroneWeatherSample | null): boolean | null {
  if (weather === null) return null;
  const { droneWindMs, dronePrecipitationMmH, droneVisibilityM } = MODERN_WAR.weather;
  const { windSpeed, precipitation, visibility } = weather;
  if (windSpeed !== null && windSpeed > droneWindMs) return true;
  if (precipitation !== null && precipitation > dronePrecipitationMmH) return true;
  if (visibility !== null && visibility < droneVisibilityM) return true;
  if (windSpeed === null || precipitation === null || visibility === null) return null;
  return false;
}