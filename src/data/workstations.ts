import type { WorkstationDefinition } from '../types/game';

export const WORKSTATIONS: WorkstationDefinition[] = [
  {
    id: 'ws_office_desk',
    name: 'Standard Office Desk',
    description: 'General operator desk with PC monitor and ergonomic chair. Supports one assigned employee.',
    price: 320,
    width: 2,
    height: 1,
    rotatable: true,
    compatibleRole: 'any',
    efficiencyBonus: 1.0,
    spriteKey: 'ws_office_desk',
  },
  {
    id: 'ws_tech_workbench',
    name: 'Technician Workbench',
    description: 'Equipped diagnostics bench with soldering station, tool chest, and repair terminal (+20% repair speed).',
    price: 680,
    width: 2,
    height: 1,
    rotatable: true,
    compatibleRole: 'technician',
    efficiencyBonus: 1.2,
    spriteKey: 'ws_tech_workbench',
  },
  {
    id: 'ws_trader_desk',
    name: 'Trader Workstation',
    description: 'Dedicated multi-monitor trading desk with live market charts, ticker feed, and executive chair.',
    price: 1250,
    width: 2,
    height: 1,
    rotatable: true,
    compatibleRole: 'trader',
    efficiencyBonus: 1.05,
    spriteKey: 'ws_trader_desk',
  },
  {
    id: 'ws_advanced_trader_desk',
    name: 'Advanced Quant Trading Desk',
    description: 'Triple-display panoramic trading terminal with Bloomberg-style analytics and ambient LED glow (+15% trade execution).',
    price: 3400,
    width: 2,
    height: 2,
    rotatable: true,
    compatibleRole: 'trader',
    efficiencyBonus: 1.15,
    isAdvanced: true,
    spriteKey: 'ws_advanced_trader_desk',
  },
];

export const WORKSTATION_MAP: Record<string, WorkstationDefinition> = Object.fromEntries(
  WORKSTATIONS.map((ws) => [ws.id, ws]),
);
