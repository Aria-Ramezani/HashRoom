export const GAME_VERSION = 2;

export const TIME_CONFIG = {
  /** 1 real second = 10 in-game minutes */
  realSecondsPerGame10Minutes: 1,
  daysPerMonth: 30,
  monthsPerYear: 12,
} as const;

export const STARTING_STATE = {
  cash: 1200,
  hunger: 85,
  health: 100,
  contractId: 'contract_starter',
  propertyId: 'starter_house',
} as const;

export const ELECTRICITY_CONFIG = {
  /** Starter property utility connection capacity in watts (~2 kW configurable) */
  baseUtilityCapacityWatts: 2000,
  ratePerKwh: 0.14,
  baseMonthlyUtilityFee: 20,
  reconnectionFee: 150,
  billDueDays: 5,
  solarPeakStartHour: 6,
  solarPeakEndHour: 19,
  generatorWearPerHour: 0.06,
  batteryWearPerHour: 0.02,
} as const;

export const SURVIVAL_CONFIG = {
  hungerDecayPerHour: 1.25,
  healthDecayWhenStarvingPerHour: 4.0,
  healthRegenWhenWellFedPerHour: 1.0,
  lowHungerThreshold: 25,
  emergencyRecoveryCost: 200,
  emergencyHungerRestore: 60,
  emergencyHealthRestore: 50,
} as const;

export const TEMPERATURE_CONFIG = {
  ambientBase: 22,
  optimalMaxTemp: 45,
  warningTemp: 55,
  criticalTemp: 70,
  maxRoomTemp: 90,
  heatPerUnitFactor: 0.08,
  naturalDissipationRate: 0.12,
} as const;

export const MARKET_CONFIG = {
  transactionFeeRate: 0.015,
  /** 30 days * 24 hours */
  maxHistoryPoints: 720,
  eventChancePerHour: 0.04,
  maxActiveEvents: 3,
  npcTradeChancePerHour: 0.65,
  slippageLiquidityFactor: 0.0025,
  maxSlippagePct: 0.12,
} as const;

export const MINING_CONFIG = {
  durabilityLossPerHour: 0.08,
  repairCostPerPoint: 1.5,
  defaultPoolFeeRate: 0.01,
} as const;

export const RESALE_CONFIG = {
  minDepreciation: 0.2,
  maxDepreciation: 0.5,
  baseDiscount: 0.2,
  maxAgeFactor: 0.12,
  ageHoursForMax: 720, // 30 in-game days
  maxUsageFactor: 0.1,
  operatingHoursForMax: 500,
  maxConditionFactor: 0.1,
  repairFactorPerRepair: 0.02,
  maxRepairFactor: 0.08,
} as const;

export const EMPLOYEE_CONFIG = {
  /** 5 minutes of active gameplay between trader candidate refreshes */
  traderRefreshIntervalSeconds: 300,
  candidatesPerCycle: 4,
  repairTriggerDurability: 80,
  criticalRepairDurability: 35,
  technicianRepairCostDiscount: 0.35, // technicians repair 35% cheaper than emergency manual repair
  severanceRatio: 0.25, // 25% of monthly salary on dismissal
  unpaidMoralePenalty: 25,
  lowMoraleEfficiencyFloor: 0.65,
} as const;

export const PROPERTY_CONFIG = {
  starterMaxFloors: 3,
} as const;
