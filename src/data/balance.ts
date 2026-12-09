export const GAME_VERSION = 1;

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
} as const;

export const ELECTRICITY_CONFIG = {
  ratePerKwh: 0.14,
  reconnectionFee: 150,
  billDueDays: 5,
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
