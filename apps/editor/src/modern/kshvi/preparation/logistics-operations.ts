import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { SupplyDeliveryPreview } from '../../../../../../packages/kshvi/src/logistics/delivery-plan';
import type { SupplyPlan, SupplyRequest } from '../../../../../../packages/kshvi/src/logistics/supply-request';

export function emptySupplyPlan(): SupplyPlan {
  return {
    id: crypto.randomUUID(), actionPlanVersion: 1, linkedActionPlanVersion: 1,
    requests: [], actionTasks: [], routes: [], reserves: {}, reportingSchedule: [], approved: false,
    transports: [],
    nodes: [],
  };
}

export function applySupplyPreview(draft: PreparationDraft, input: {
  request: SupplyRequest;
  preview: SupplyDeliveryPreview;
  routeId: string;
  availableQuantity: number | null;
}): PreparationDraft {
  const current = draft.logistics ?? emptySupplyPlan();
  const requests = [...current.requests.filter(item => item.id !== input.request.id), input.preview.request];
  const routes = [...current.routes.filter(route => !route.requestIds.includes(input.request.id))];
  routes.push({ routeId: input.routeId, requestIds: [input.request.id], status: input.preview.routeStatus });
  const plan: SupplyPlan = {
    ...current, requests, routes,
    reserves: { ...current.reserves, [input.request.resourceId]: input.preview.remainingQuantity },
    transports: input.preview.transports,
  };
  return { ...draft, logistics: plan };
}

export function removeSupplyRequest(draft: PreparationDraft, requestId: string): PreparationDraft {
  const current = draft.logistics;
  if (!current) return draft;
  const requests = current.requests.filter(item => item.id !== requestId);
  const routes = current.routes
    .map(route => ({ ...route, requestIds: route.requestIds.filter(id => id !== requestId) }))
    .filter(route => route.requestIds.length > 0 || !requestId);
  return { ...draft, logistics: { ...current, requests, routes } };
}
