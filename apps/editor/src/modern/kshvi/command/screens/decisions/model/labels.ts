import type {
  ActionType,
  ConflictKind,
  EscalationReason,
  FeasibilityIssue,
  RejectReason,
  RiskLevel,
  StaffAreaId,
} from '@def-ops/kshvi/command';
import { STAFF_AREAS } from '@def-ops/kshvi/command';

export const ESCALATION_REASON_LABELS: Readonly<Record<EscalationReason, string>> = {
  DEADLINE: 'Срок истекает',
  CONFLICT: 'Столкновение с другой областью',
  OUT_OF_BOUNDS: 'Выход за границы',
  HIGH_LOSSES: 'Высокий риск потерь',
  JUNCTION_THREAT: 'Угроза стыку',
};

export const REJECT_REASON_LABELS: Readonly<Record<RejectReason, string>> = {
  OUT_OF_INTENT: 'Не соответствует замыслу',
  CONFLICT: 'Столкновение с другим решением',
  TOO_RISKY: 'Слишком большой риск',
  TOO_LATE: 'Опоздало',
  SUPERSEDED: 'Заменено другим вариантом',
};

export const DECISION_STATUS_LABELS = {
  DRAFT: 'Собирается',
  PROPOSED: 'Ждёт командующего',
  ACCEPTED: 'Принято',
  REJECTED: 'Отклонено',
  SENT: 'Отправлено',
  DELIVERED: 'Доведено',
  EXECUTING: 'Исполняется',
  DONE: 'Исполнено',
  NOT_DELIVERED: 'Не доведено: нет связи',
  FAILED: 'Сорвано',
} as const;

export const SECTION_STATUS_LABELS = {
  OPEN: 'Открыта',
  DECIDED: 'Решена',
  DEAD: 'Погасла',
} as const;

export const FEASIBILITY_LABELS: Readonly<Record<FeasibilityIssue['code'], string>> = {
  NO_UNITS: 'Не выбраны силы',
  UNIT_BUSY: 'Силы заняты другим решением',
  NO_RESOURCE: 'Не хватает ресурса',
  NO_COMMS: 'Нет связи',
  OUT_OF_BOUNDS: 'Вне границ области',
  TOO_LATE: 'Не успевает до срока',
  NO_TARGET: 'Не указана цель',
  NODE_DESTROYED: 'Узел уничтожен',
  MORALE_REFUSAL: 'Отказ по моральному состоянию',
};

export const RESOURCE_UNIT_LABELS: Readonly<Record<NonNullable<ActionType['resource']>, string>> = {
  MISSILES: 'ракет',
  SORTIES: 'вылетов',
  DRONES: 'беспилотников',
  SUPPLY_TONS: 'т',
  AMMO_SALVOS: 'залпов',
};

export const RESOURCE_TITLES: Readonly<Record<NonNullable<ActionType['resource']>, string>> = {
  MISSILES: 'Ракетный запас',
  SORTIES: 'Вылеты',
  DRONES: 'Беспилотники',
  SUPPLY_TONS: 'Подвоз',
  AMMO_SALVOS: 'Боеприпасы',
};

export const RISK_LEVEL_LABELS: Readonly<Record<RiskLevel, string>> = {
  CAUTIOUS: 'Осторожно',
  NORMAL: 'Обычно',
  BOLD: 'Рискованно',
};

export const CONFLICT_KIND_LABELS: Readonly<Record<ConflictKind, string>> = {
  UNITS: 'Одни и те же силы',
  RESOURCE: 'Один ресурс',
  SKY: 'Одно небо',
  ROAD: 'Одна дорога',
};

export const AREA_KEYS = Object.fromEntries(
  STAFF_AREAS.map((area, index) => [area, `Alt+${index + 1}`]),
) as Readonly<Record<StaffAreaId, string>>;

export const COMMANDER_KEY = 'Alt+0';