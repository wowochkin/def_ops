import type { MoraleRangeId } from '../../forces/morale-model';

export type MoraleBandId = MoraleRangeId;
export type MoraleCauseId =
  | 'LOSSES'
  | 'FATIGUE'
  | 'SKY'
  | 'COMMS'
  | 'ENCIRCLEMENT'
  | 'MAJOR_EVENT'
  | 'DECISION_FAILED'
  | 'SUCCESS'
  | 'REST'
  | 'ROTATION'
  | 'MEDEVAC';

export const MORALE_CAUSE_LABELS: Readonly<Record<MoraleCauseId, string>> = {
  LOSSES: 'Потери',
  FATIGUE: 'Непрерывный бой',
  SKY: 'Давление неба',
  COMMS: 'Нарушение связи',
  ENCIRCLEMENT: 'Окружение',
  MAJOR_EVENT: 'Событие большого размера',
  DECISION_FAILED: 'Сорванная задача',
  SUCCESS: 'Успех',
  REST: 'Отдых',
  ROTATION: 'Ротация',
  MEDEVAC: 'Своевременная эвакуация раненых',
};

export const MORALE_BAND_LABELS: Readonly<Record<MoraleBandId, string>> = {
  HIGH: 'Высокое',
  STABLE: 'Устойчивое',
  LOW: 'Сниженное',
  CRITICAL: 'Критическое',
};

export type UnitMoraleTrack = Readonly<{
  unitId: string;
  initial: number | null;
  initialAssumptionId: string | null;
  combatMinutes: number;
  quietMinutes: number;
  lastLosses: number;
  lastKilled: number;
  lastWoundedRiseAt: string | null;
  belowRefusalSince: string | null;
  pending: Readonly<Partial<Record<MoraleCauseId, number>>>;
  pendingCauses: readonly Readonly<{ cause: MoraleCauseId; delta: number; ref: string | null }>[];
  sinceCheckpoint: Readonly<Partial<Record<MoraleCauseId, number>>>;
  atCheckpoint: number | null;
  lastEmitted: number | null;
  appliedRefs: readonly string[];
}>;

export type CommandMoraleState = Readonly<{
  tracks: Readonly<Record<string, UnitMoraleTrack>>;
  lastSeenSeq: number;
  checkpointIndex: number;
  refusals: Readonly<Record<string, number>>;
}>;