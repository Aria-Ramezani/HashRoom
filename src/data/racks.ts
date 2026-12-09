import type { RackDefinition } from '../types/game';

export const RACKS: RackDefinition[] = [
  {
    id: 'basic_shelf',
    name: 'Basic Shelf',
    description: 'Sturdy steel utility shelf holding up to 2 mining machines.',
    price: 250,
    capacity: 2,
    width: 1,
    height: 1,
    rotatable: true,
    spriteKey: 'rack_basic',
  },
  {
    id: 'standard_rack',
    name: 'Standard Rack',
    description: 'Open-frame server rack with space for 4 mining machines and clean cable routing.',
    price: 700,
    capacity: 4,
    width: 2,
    height: 1,
    rotatable: true,
    spriteKey: 'rack_standard',
  },
  {
    id: 'industrial_rack',
    name: 'Industrial Rack',
    description: 'High-density data center cabinet supporting up to 6 mining machines.',
    price: 1600,
    capacity: 6,
    width: 2,
    height: 2,
    rotatable: true,
    spriteKey: 'rack_industrial',
  },
];

export const RACK_MAP: Record<string, RackDefinition> = Object.fromEntries(
  RACKS.map((rack) => [rack.id, rack]),
);
