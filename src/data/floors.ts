import type {
  ElectricityUpgradeDefinition,
  FloorDefinition,
  RoomUpgradeDefinition,
} from '../types/game';

export const FLOORS: FloorDefinition[] = [
  {
    id: 'starter_room',
    name: 'Starter Room',
    description: 'Modest basement studio with basic 3 kW wiring and room for your first racks.',
    width: 12,
    height: 8,
    price: 0,
    ambientTemp: 23,
  },
  {
    id: 'small_floor',
    name: 'Small Expansion Floor',
    description: 'Clean tiled annex room with better airflow for growing operations.',
    width: 10,
    height: 8,
    price: 2500,
    ambientTemp: 22,
  },
  {
    id: 'medium_floor',
    name: 'Medium Industrial Floor',
    description: 'Spacious concrete floor built for high-density racks and heavy cooling.',
    width: 14,
    height: 10,
    price: 6000,
    ambientTemp: 21,
  },
  {
    id: 'large_floor',
    name: 'Large Data Hall',
    description: 'Enterprise-scale server hall with cool ambient intake and massive capacity.',
    width: 18,
    height: 14,
    price: 12000,
    ambientTemp: 20,
  },
];

export const FLOOR_MAP: Record<string, FloorDefinition> = Object.fromEntries(
  FLOORS.map((floor) => [floor.id, floor]),
);

export const ELECTRICITY_CONTRACTS: ElectricityUpgradeDefinition[] = [
  {
    id: 'contract_starter',
    name: 'Starter 3 kW Line',
    description: 'Standard residential breaker supporting up to 3,000W of continuous load.',
    capacityWatts: 3000,
    price: 0,
    monthlyFixedFee: 25,
  },
  {
    id: 'contract_residential',
    name: 'Residential Plus 6 kW',
    description: 'Upgraded twin-phase panel supporting up to 6,000W.',
    capacityWatts: 6000,
    price: 500,
    monthlyFixedFee: 45,
  },
  {
    id: 'contract_commercial',
    name: 'Commercial 12 kW Feed',
    description: 'Dedicated commercial service drop supporting up to 12,000W.',
    capacityWatts: 12000,
    price: 1400,
    monthlyFixedFee: 85,
  },
  {
    id: 'contract_industrial',
    name: 'Industrial 25 kW Substation',
    description: 'Heavy-duty three-phase feed built for 25,000W of mining hardware.',
    capacityWatts: 25000,
    price: 3500,
    monthlyFixedFee: 160,
  },
  {
    id: 'contract_datacenter',
    name: 'Data Center 50 kW Trunk',
    description: 'High-voltage utility trunk delivering a massive 50,000W capacity.',
    capacityWatts: 50000,
    price: 8000,
    monthlyFixedFee: 300,
  },
];

export const CONTRACT_MAP: Record<string, ElectricityUpgradeDefinition> = Object.fromEntries(
  ELECTRICITY_CONTRACTS.map((contract) => [contract.id, contract]),
);

export const ROOM_UPGRADES: RoomUpgradeDefinition[] = [
  {
    id: 'upgrade_insulation',
    name: 'Thermal Insulation',
    description: 'Reflective wall paneling that reduces ambient room temperature by 3°C.',
    price: 650,
    effectType: 'insulation',
    effectValue: 3,
  },
  {
    id: 'upgrade_wiring',
    name: 'Copper Busbar Wiring',
    description: 'Low-resistance busbars that improve power efficiency by 5% on this floor.',
    price: 800,
    effectType: 'wiring',
    effectValue: 0.05,
  },
  {
    id: 'upgrade_ventilation',
    name: 'Roof Exhaust Ducts',
    description: 'Passive ceiling ducting adding 10 cooling power to this floor.',
    price: 900,
    effectType: 'ventilation',
    effectValue: 10,
  },
];

export const ROOM_UPGRADE_MAP: Record<string, RoomUpgradeDefinition> = Object.fromEntries(
  ROOM_UPGRADES.map((upgrade) => [upgrade.id, upgrade]),
);
