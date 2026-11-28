import type { Rng } from './types';

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

function fnv1a64(input: string): bigint {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * FNV_PRIME) & MASK64;
  }
  return hash;
}

function splitmix64(x: bigint): bigint {
  let z = (x + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

function drawValue(seed: string, counter: number, purpose: string): number {
  const key = `${seed}|${counter}|${purpose}`;
  const hashed = fnv1a64(key);
  const mixed = splitmix64(hashed);
  return Number(mixed >> 11n) / 2 ** 53;
}

function journalMismatch(expectedPurpose: string): never {
  throw new Error(`Журнал расходится с расчётом: ожидался вызов «${expectedPurpose}»`);
}

export function createRng(
  seed: string,
  counter: number,
  onDraw?: (draw: Readonly<{ purpose: string; counter: number; value: number }>) => void,
): Rng {
  let current = counter;
  return {
    next(purpose: string) {
      const at = current;
      const value = drawValue(seed, at, purpose);
      onDraw?.({ purpose, counter: at, value });
      current += 1;
      return value;
    },
    state() {
      return { seed, counter: current };
    },
  };
}

export function replayRng(
  seed: string,
  counter: number,
  draws: readonly Readonly<{ purpose: string; counter: number; value: number }>[],
): Rng {
  let current = counter;
  let index = 0;
  return {
    next(purpose: string) {
      const expected = draws[index];
      if (expected === undefined) {
        journalMismatch(purpose);
      }
      if (expected.purpose !== purpose || expected.counter !== current) {
        current += 1;
        journalMismatch(expected.purpose);
      }
      const value = expected.value;
      index += 1;
      current += 1;
      return value;
    },
    state() {
      return { seed, counter: current };
    },
  };
}