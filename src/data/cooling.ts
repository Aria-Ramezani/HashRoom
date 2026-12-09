import type { CoolingDefinition } from '../types/game';

export const COOLING_ITEMS: CoolingDefinition[] = [
  {
    id: 'vent_fan',
    name: 'Small Ventilation Fan',
    description: 'Low-wattage exhaust fan to help circulate warm air out of starter rooms.',
    price: 160,
    coolingPower: 8,
    powerWatts: 120,
    width: 1,
    height: 1,
    rotatable: true,
    spriteKey: 'cool_vent',
  },
  {
    id: 'industrial_fan',
    name: 'Industrial Cooling Fan',
    description: 'High-airflow floor blower built for medium mining setups.',
    price: 450,
    coolingPower: 20,
    powerWatts: 320,
    width: 1,
    height: 1,
    rotatable: true,
    spriteKey: 'cool_fan',
  },
  {
    id: 'air_conditioner',
    name: 'Air Conditioner',
    description: 'Dedicated split-unit AC that actively chills hot server rooms.',
    price: 1100,
    coolingPower: 45,
    powerWatts: 850,
    width: 2,
    height: 1,
    rotatable: true,
    spriteKey: 'cool_ac',
  },
  {
    id: 'advanced_cooling',
    name: 'Advanced Cooling System',
    description: 'Commercial-grade CRAC chiller capable of taming dense industrial halls.',
    price: 2800,
    coolingPower: 110,
    powerWatts: 1900,
    width: 2,
    height: 2,
    rotatable: true,
    spriteKey: 'cool_advanced',
  },
];

export const COOLING_MAP: Record<string, CoolingDefinition> = Object.fromEntries(
  COOLING_ITEMS.map((item) => [item.id, item]),
);
