export type CryptoId = 'PIXEL' | 'BYTE' | 'NOVA' | 'FLUX' | 'LUMA';

export type CryptoSymbol = 'PXL' | 'BYT' | 'NVA' | 'FLX' | 'LMA';

export type MiningAlgorithm =
  | 'Scrypt'
  | 'SHA-256'
  | 'GPU-MemHard'
  | 'Equihash'
  | 'RandomX';

export type MachineCategory = 'CPU' | 'GPU' | 'ASIC' | 'HYBRID';

export type PowerStatus = 'ONLINE' | 'OVERLOADED' | 'DISCONNECTED';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'danger';

export type GameSpeed = 0 | 1 | 2 | 4;

export type NavSection =
  | 'room'
  | 'shop'
  | 'mining'
  | 'market'
  | 'casino'
  | 'electricity'
  | 'inventory'
  | 'property'
  | 'survival'
  | 'settings';

export type ShopCategory =
  | 'machines'
  | 'racks'
  | 'room_upgrades'
  | 'electricity'
  | 'cooling'
  | 'decorations'
  | 'food';

export type PlaceableCategory = 'rack' | 'cooling' | 'decoration';

export type Rotation = 0 | 90 | 180 | 270;

export interface MachineDefinition {
  id: string;
  name: string;
  category: MachineCategory;
  description: string;
  price: number;
  hashrate: number; // primary H/s (or MH/s equivalent units in game)
  supportedAlgorithms: MiningAlgorithm[];
  hashrateByAlgorithm: Partial<Record<MiningAlgorithm, number>>;
  powerWatts: number;
  heatOutput: number; // heat units per hour
  tempLimit: number; // °C thermal throttling threshold
  criticalTempLimit: number; // °C emergency thermal shutdown
  efficiency: number; // 0.5 - 1.5 multiplier
  reliability: number; // 0.7 - 0.99 (slower durability loss)
  maxDurability: number;
  targetCoin: CryptoId;
  spriteKey: string;
  tier: number;
}

export interface RackDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  capacity: number;
  width: number; // grid cells
  height: number; // grid cells
  rotatable: boolean;
  spriteKey: string;
}

export interface CoolingDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  coolingPower: number; // °C reduction capacity
  powerWatts: number;
  width: number;
  height: number;
  rotatable: boolean;
  spriteKey: string;
}

export interface DecorationDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  width: number;
  height: number;
  rotatable: boolean;
  comfortBonus: number;
  spriteKey: string;
}

export interface FoodDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  hungerRestore: number;
  healthRestore: number;
  spriteKey: string;
}

export interface FloorDefinition {
  id: string;
  name: string;
  description: string;
  width: number; // columns
  height: number; // rows
  price: number;
  ambientTemp: number; // base °C
}

export interface ElectricityUpgradeDefinition {
  id: string;
  name: string;
  description: string;
  capacityWatts: number;
  price: number;
  monthlyFixedFee: number;
}

export interface RoomUpgradeDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  effectType: 'insulation' | 'wiring' | 'ventilation';
  effectValue: number;
}

export interface CryptoDefinition {
  id: CryptoId;
  name: string;
  symbol: CryptoSymbol;
  algorithm: MiningAlgorithm;
  description: string;
  initialPrice: number;
  minPrice: number;
  maxPrice: number;
  volatility: number; // e.g., 0.025, 0.055, 0.095
  baseBlockReward: number; // coins per unit hashrate per hour
  blockReward: number; // coins awarded per network block
  blockInterval: number; // target seconds per block
  difficulty: number;
  networkHashrate: number; // baseline network hashrate
  circulatingSupply: number;
  maxSupply: number;
  initialMarketCap: number;
  initialVolume24h: number;
  color: string;
}

export interface AchievementDefinition {
  id: string;
  name: string;
  description: string;
  rewardCash: number;
  iconKey: string;
}

export interface MachineInstance {
  instanceId: string;
  definitionId: string;
  enabled: boolean;
  durability: number; // 0 - 100
  targetCoin: CryptoId;
  totalMined: number;
  poolFeeRate?: number; // 0 - 0.1 (defaults to MINING_CONFIG.defaultPoolFeeRate)
  overheated?: boolean;
}

export interface PlacedObject {
  instanceId: string;
  definitionId: string;
  category: PlaceableCategory;
  gridX: number;
  gridY: number;
  rotation: Rotation;
  // For racks:
  slots?: (string | null)[]; // machine instanceIds
  // For cooling:
  enabled?: boolean;
}

export interface FloorInstance {
  instanceId: string;
  definitionId: string;
  name: string;
  width: number;
  height: number;
  doorX: number;
  doorY: number;
  panelX: number;
  panelY: number;
  objects: PlacedObject[];
  temperature: number; // current °C
  upgrades: string[]; // RoomUpgradeDefinition IDs
}

export interface InventoryState {
  racks: { instanceId: string; definitionId: string }[];
  machines: MachineInstance[];
  cooling: { instanceId: string; definitionId: string }[];
  decorations: { instanceId: string; definitionId: string }[];
  foods: Record<string, number>; // foodId -> quantity
}

export interface ElectricityBill {
  id: string;
  month: number;
  year: number;
  kwhConsumed: number;
  ratePerKwh: number;
  fixedFee: number;
  additionalCharges: number;
  totalAmount: number;
  dueDay: number;
  dueMonth: number;
  dueYear: number;
  paid: boolean;
  overdue: boolean;
}

export interface MarketPricePoint {
  timestampMinutes: number; // total in-game minutes
  price: number;
}

export interface MarketEvent {
  id: string;
  title: string;
  description: string;
  coin: CryptoId | 'ALL';
  driftModifier: number; // per-hour drift
  volatilityMultiplier: number;
  remainingMinutes: number;
}

export interface CryptoMarketState {
  id: CryptoId;
  currentPrice: number;
  previousDayPrice: number;
  history: MarketPricePoint[];
  difficultyMultiplier: number;
  marketCap: number;
  circulatingSupply: number;
  volume24h: number;
  sentiment: number; // -1 to +1
  momentum: number; // EMA of log returns
  netOrderFlow: number; // net buy/sell pressure
  networkHashrate: number;
}

export interface PortfolioPosition {
  costBasisUsd: number;
  avgEntryPrice: number;
  realizedPnlUsd: number;
}

export interface MarketTransaction {
  id: string;
  timestampMinutes: number;
  dateLabel: string;
  type: 'BUY' | 'SELL';
  coin: CryptoId;
  amount: number;
  pricePerCoin: number;
  fee: number;
  slippagePct?: number;
  realizedPnl?: number;
  totalCash: number;
}

export interface GameTimeState {
  minute: number; // 0 - 59
  hour: number; // 0 - 23
  day: number; // 1 - 30
  month: number; // 1 - 12
  year: number; // starts at 1
  totalMinutes: number;
  speed: GameSpeed;
}

export interface PlayerStats {
  totalCoinsMined: Record<CryptoId, number>;
  totalCoinsSold: Record<CryptoId, number>;
  totalTrades: number;
  totalMoneyEarned: number;
  totalElectricityPaid: number;
  totalRealSecondsPlayed: number;
  totalMachinesPurchased: number;
  highestDailyRevenue: number;
  currentDayRevenue: number;
}

export interface AudioSettings {
  musicVolume: number; // 0 - 1
  sfxVolume: number; // 0 - 1
  muted: boolean;
}

export interface GameNotification {
  id: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  timestampMinutes: number;
  read: boolean;
}

export interface TutorialState {
  active: boolean;
  step: number; // 0..7
  completed: boolean;
}

export interface GameState {
  version: number;
  cash: number;
  hunger: number; // 0 - 100
  health: number; // 0 - 100
  time: GameTimeState;
  activeFloorId: string;
  floors: FloorInstance[];
  inventory: InventoryState;
  machinesById: Record<string, MachineInstance>; // all owned machines (placed or in inventory)
  wallets: Record<CryptoId, number>;
  electricity: {
    contractId: string;
    capacityWatts: number;
    currentDemandWatts: number;
    status: PowerStatus;
    breakerTripped: boolean;
    disconnectedForUnpaidBill: boolean;
    currentMonthKwh: number;
    reconnectionFeeDue: number;
  };
  bills: ElectricityBill[];
  market: Record<CryptoId, CryptoMarketState>;
  portfolio: Record<CryptoId, PortfolioPosition>;
  activeMarketEvents: MarketEvent[];
  transactions: MarketTransaction[];
  achievementsUnlocked: string[];
  stats: PlayerStats;
  audio: AudioSettings;
  tutorial: TutorialState;
  notifications: GameNotification[];
  hasStarted: boolean;
}
