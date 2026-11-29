export const COMMAND_DECIDE = 'command:decide';
export const COMMAND_AREA = 'command:area';
export const COMMAND_TECHNICAL_STOP = 'command:technical-stop';

export const COMMANDER_ROLE = 'COMMANDER';
export const STAFF_OFFICER_ROLE = 'STAFF_OFFICER';
export const TECHNICAL_OPS_ROLE = 'TECHNICAL_OPS';

export const COMMANDER_AUTHORITIES = ['exercise:read', 'exercise:conduct', 'projection:read', COMMAND_DECIDE, COMMAND_AREA] as const;
export const STAFF_OFFICER_AUTHORITIES = ['exercise:read', 'projection:read', COMMAND_AREA] as const;
export const TECHNICAL_OPS_AUTHORITIES = ['exercise:read', 'exercise:conduct', COMMAND_TECHNICAL_STOP] as const;