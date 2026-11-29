import type { AgentBoldness } from '../command-scenario';
import { COMMAND_AGENTS, unitHash } from './coefficients';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

export function nextPressure(
  prev: number,
  input: Readonly<{
    boldness: AgentBoldness;
    intensity: number;
    dtMinutes: number;
    ownLossShare: number;
    blowStruck: boolean;
  }>,
): number {
  const { gainPerHour, lossRelief, afterBlowCarry } = COMMAND_AGENTS.pressure;
  const gain = gainPerHour[input.boldness] * input.intensity * (input.dtMinutes / 60);
  let next = clamp(prev + gain - lossRelief * input.ownLossShare, 0, 1);
  if (input.blowStruck) next *= afterBlowCarry;
  return next;
}

export function effortBudget(boldness: AgentBoldness, pressure: number): number {
  return Math.floor(COMMAND_AGENTS.budget.base[boldness] * (0.5 + pressure));
}

export function nextAgentCycleAt(seed: string, sideId: string, cycleIndex: number, now: string): string {
  const { baseMinutes, jitter } = COMMAND_AGENTS.cycle;
  const hash = unitHash(seed, sideId, cycleIndex, 'next');
  const minutes = baseMinutes * (1 + (hash - 0.5) * 2 * jitter);
  return addMinutes(now, minutes);
}