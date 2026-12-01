/** @typedef {1 | 2 | 3} SoakScreen */

/**
 * @typedef {object} SoakWindowReport
 * @property {SoakScreen} screen
 * @property {number} payloadMaxBytes
 * @property {readonly { showHour: number; mb: number }[]} heapSamples
 * @property {number | null} frameP95Ms
 * @property {number | null} resyncMs
 */

/**
 * @typedef {object} SoakReport
 * @property {readonly SoakWindowReport[]} windows
 * @property {'frames' | 'duration' | 'all'} [phase]
 */

export const COMMAND_BUDGETS = /** @type {const} */ ({
  tickPayloadBytes: 204800,
  heapGrowthMbPerHour: 50,
  frameP95Ms: 33,
});

const RESYNC_LIMIT_MS = 5000;

/**
 * @param {readonly number[]} values
 * @param {number} p percentile 0–100
 */
export function percentile(values, p) {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.ceil(sorted.length * (p / 100)) - 1;
  return sorted[Math.max(0, index)];
}

/**
 * @param {readonly Readonly<{ x: number; y: number }>[]} points
 */
export function linearSlope(points) {
  const n = points.length;
  if (n < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const { x, y } of points) {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (n * sumXY - sumX * sumY) / denom;
}

/**
 * @param {readonly { showHour: number; mb: number }[]} samples
 */
function heapGrowthMbPerShowHour(samples) {
  if (samples.length < 2) return 0;
  const points = samples.map(sample => ({ x: sample.showHour, y: sample.mb }));
  return linearSlope(points);
}

/**
 * @param {SoakReport} report
 */
/**
 * @param {'frames' | 'duration' | 'all'} phase
 * @param {number} durationSpeed
 */
export function soakPreparePlan(phase, durationSpeed) {
  /** @type {ReadonlyArray<Readonly<{ phase: 'frames' | 'duration'; soakSpeed: number }>>} */
  const plan = [];
  if (phase === 'frames' || phase === 'all') plan.push({ phase: 'frames', soakSpeed: 1 });
  if (phase === 'duration' || phase === 'all') plan.push({ phase: 'duration', soakSpeed: durationSpeed });
  return plan;
}

/**
 * @param {readonly Readonly<{ ok: boolean; breaches: readonly string[] }>[]} parts
 */
export function combinePhaseVerdicts(parts) {
  /** @type {string[]} */
  const breaches = [];
  for (const part of parts) {
    if (!part.ok) breaches.push(...part.breaches);
  }
  return { ok: breaches.length === 0, breaches };
}

export function evaluateSoak(report) {
  /** @type {string[]} */
  const breaches = [];
  for (const window of report.windows) {
    const screen = window.screen;
    if (window.payloadMaxBytes > COMMAND_BUDGETS.tickPayloadBytes) {
      const kb = Math.round(window.payloadMaxBytes / 1024);
      const budgetKb = Math.round(COMMAND_BUDGETS.tickPayloadBytes / 1024);
      breaches.push(`Окно ${screen}: сообщение шага ${kb} КБ при бюджете ${budgetKb} КБ`);
    }
    const heapSlope = heapGrowthMbPerShowHour(window.heapSamples);
    if (heapSlope > COMMAND_BUDGETS.heapGrowthMbPerHour) {
      const rounded = Math.round(heapSlope);
      breaches.push(`Окно ${screen}: рост кучи ${rounded} МБ/час при бюджете ${COMMAND_BUDGETS.heapGrowthMbPerHour}`);
    }
    if (window.frameP95Ms !== null && window.frameP95Ms > COMMAND_BUDGETS.frameP95Ms) {
      breaches.push(
        `Окно ${screen}: 95-й процентиль кадра ${window.frameP95Ms} мс при бюджете ${COMMAND_BUDGETS.frameP95Ms}`,
      );
    }
    if (window.resyncMs !== null && window.resyncMs > RESYNC_LIMIT_MS) {
      const seconds = Math.round(window.resyncMs / 1000);
      breaches.push(`Окно ${screen}: возврат после обрыва ${seconds} с при пределе 5 с`);
    }
  }
  return { ok: breaches.length === 0, breaches };
}