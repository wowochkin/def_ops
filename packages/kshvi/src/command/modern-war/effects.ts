import type { EventEffect } from '@def-ops/kshvi-events';
import type { NodeStatus } from './types';

export function infrastructureEffect(nodeId: string, status: NodeStatus): EventEffect {
  return {
    type: 'catalog.effect',
    operation: 'updateInfrastructureState',
    target: { domain: 'infrastructure', ref: nodeId },
    mechanism: 'phenomenon',
    reason: 'infrastructure',
    parameters: { status },
  };
}

export function routeClosedEffect(routeId: string): EventEffect {
  return {
    type: 'catalog.effect',
    operation: 'closeRoute',
    target: { domain: 'route', ref: routeId },
    mechanism: 'phenomenon',
    reason: 'route',
  };
}

export function terrainEffect(zoneId: string, status: 'CLOSED' | 'RESTRICTED' | 'OPEN'): EventEffect {
  return { type: 'terrain.state', areaId: zoneId, status };
}

export function commsEffect(zoneId: string, status: 'DEGRADED' | 'UNAVAILABLE'): EventEffect {
  return { type: 'communication.state', channelId: zoneId, status };
}