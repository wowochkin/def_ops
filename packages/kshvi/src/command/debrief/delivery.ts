import type { OperationState } from '../operation/types';
import type { DecisionReview, DeliveryCost, PlanFactRow } from './types';

export function buildDeliveryCost(
  reviews: readonly DecisionReview[],
  final: OperationState,
  planFactRows: readonly PlanFactRow[],
): DeliveryCost {
  const endAt = final.clock.endAt;
  const items: DeliveryCost['items'][number][] = [];

  for (const review of reviews) {
    const { delivery, forecast } = review;
    const hasDelay = typeof delivery.delayMinutes === 'number' && delivery.delayMinutes > 0;
    const hasLate = typeof delivery.lateAgainstDeadlineMinutes === 'number' && delivery.lateAgainstDeadlineMinutes > 0;
    const notDelivered = delivery.notDelivered;
    if (!hasDelay && !hasLate && !notDelivered) continue;

    const acceptedAt = delivery.acceptedAt;
    const transitEnd = delivery.deliveredAt ?? endAt;
    const indicatorSet = new Set(forecast?.affectedIndicatorIds ?? []);
    const brokenWhileInTransit: DeliveryCost['items'][number]['brokenWhileInTransit'] = [];

    if (acceptedAt && indicatorSet.size > 0) {
      const startMs = Date.parse(acceptedAt);
      const endMs = Date.parse(transitEnd);
      for (const row of planFactRows) {
        if (!row.broken || !indicatorSet.has(row.indicatorId)) continue;
        const atMs = Date.parse(row.at);
        if (atMs < startMs || atMs > endMs) continue;
        brokenWhileInTransit.push({ indicatorId: row.indicatorId, at: row.at });
      }
    }

    items.push({
      decisionId: review.decisionId,
      delayMinutes: notDelivered ? null : delivery.delayMinutes,
      notDelivered,
      lateAgainstDeadlineMinutes: delivery.lateAgainstDeadlineMinutes,
      affectedIndicatorIds: [...indicatorSet],
      brokenWhileInTransit,
    });
  }

  let delayedCount = 0;
  let notDeliveredCount = 0;
  let lateCount = 0;
  for (const item of items) {
    if (item.notDelivered) notDeliveredCount += 1;
    if (typeof item.delayMinutes === 'number' && item.delayMinutes > 0) delayedCount += 1;
    if (typeof item.lateAgainstDeadlineMinutes === 'number' && item.lateAgainstDeadlineMinutes > 0) lateCount += 1;
  }

  return { items, delayedCount, notDeliveredCount, lateCount };
}
