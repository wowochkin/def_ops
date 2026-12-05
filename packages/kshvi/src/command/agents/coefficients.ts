const FNV32_OFFSET = 0x811c9dc5;
const FNV32_PRIME = 0x01000193;
const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

export const COMMAND_AGENTS = {
  assumptionId: 'AGENT-COMMAND-V1',
  cycle: { baseMinutes: 30, jitter: 0.3 },
  pressure: {
    gainPerHour: { CAUTIOUS: 0.25, BOLD: 0.4, RECKLESS: 0.7 },
    lossRelief: 1.5,
    blowThreshold: { CAUTIOUS: 0.4, BOLD: 0.25, RECKLESS: 0.15 },
    afterBlowCarry: 0.4,
  },
  budget: {
    base: { CAUTIOUS: 3, BOLD: 5, RECKLESS: 8 },
    cost: { PROBE: 1, STRIKE: 2, MAIN_BLOW: 4 },
    maxConcurrent: { CAUTIOUS: 1, BOLD: 2, RECKLESS: 3 },
  },
  targets: {
    clusterRadiusKm: 15,
    minClusterSize: 3,
    junctionGapKm: { min: 15, max: 60 },
    junctionClearKm: 10,
    rearFactor: 1.5,
    riskRadiusKm: 25,
    depthKm: 100,
    staleMinutes: 240,
  },
  choice: {
    value: {
      CAUTIOUS: { FRONT: 1.0, CONCENTRATION: 0.7, JUNCTION: 0.6, SUPPLY: 0.5, COMMAND_POST: 0.5, REAR: 0.3 },
      BOLD: { FRONT: 0.6, CONCENTRATION: 1.0, JUNCTION: 1.2, SUPPLY: 1.1, COMMAND_POST: 1.2, REAR: 1.0 },
      RECKLESS: { FRONT: 0.3, CONCENTRATION: 1.0, JUNCTION: 1.3, SUPPLY: 1.2, COMMAND_POST: 1.4, REAR: 1.4 },
    },
    riskWeight: { CAUTIOUS: 1.5, BOLD: 0.8, RECKLESS: 0.3 },
    noise: { CAUTIOUS: 0.05, BOLD: 0.15, RECKLESS: 0.3 },
    skyBonus: 1.15,
    skyRisk: { LOW: 0, HIGH: 0.2, SATURATED: 0.4 },
    resourceShare: { CAUTIOUS: 0.05, BOLD: 0.1, RECKLESS: 0.2 },
    fireAreaKm: 1,
    attackAreaKm: 2,
  },
  deception: {
    share: { CAUTIOUS: 0.1, BOLD: 0.25, RECKLESS: 0.4 },
    decoysPerDecision: 3,
    lifetimeMinutes: 90,
    confidence: { min: 0.5, max: 0.85 },
    radiusKm: 12,
    feintOffsetKm: 40,
  },
  observationLag: {
    lagMinutes: { SATURATED: 10, HIGH: 25, LOW: 90 },
    ewMultiplier: 2,
    errorKm: { SATURATED: 2, HIGH: 6, LOW: 15 },
    confidence: { SATURATED: 0.8, HIGH: 0.6, LOW: 0.4 },
  },
  engine: { fuelReferenceKm: 300, strengthCap: 2 },
  tasks: { areaRadiusKm: 5, orderAttempts: 3, developStepKm: 20, developStages: 6 },
  mainEffort: {
    threatRadiusKm: 20,
    minConfidence: 0.3,
    contactMaxAgeMinutes: 120,
    hysteresis: 1.3,
    threatDecay: 0.5,
    minThreat: 10,
    approachWeight: 0.5,
    fireWeight: 0.3,
    reserveShare: 0.34,
    maxReserveUnits: 3,
    reserveRearKm: 4,
    reserveAreaKm: 2,
    firesPerCycle: 2,
  },
} as const;

export const AGENT_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof COMMAND_AGENTS, 'assumptionId'>>> = {
  'kshvi-agents-cycle': 'cycle',
  'kshvi-agents-tasks': 'tasks',
  'kshvi-agents-pressure': 'pressure',
  'kshvi-agents-budget': 'budget',
  'kshvi-agents-targets': 'targets',
  'kshvi-agents-choice': 'choice',
  'kshvi-agents-deception': 'deception',
  'kshvi-agents-observation-lag': 'observationLag',
  'kshvi-agents-engine': 'engine',
  'kshvi-agents-main-effort': 'mainEffort',
};

function fnv1a32(input: string): number {
  let hash = FNV32_OFFSET;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV32_PRIME) >>> 0;
  }
  return hash;
}

export function unitHash(...parts: readonly (string | number)[]): number {
  const input = parts.map(part => String(part)).join('\u0001');
  return fnv1a32(input) / 0x1_0000_0000;
}

export function agentCycleSeed(seed: string, sideId: string, cycleIndex: number): bigint {
  const input = `${seed}|${sideId}|${cycleIndex}`;
  let hash = FNV64_OFFSET;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * FNV64_PRIME) & MASK64;
  }
  return hash;
}