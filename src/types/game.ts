export type CryptoId = 'PIXEL' | 'BYTE' | 'NOVA' | 'FLUX' | 'LUMA';

export type CryptoSymbol = 'PXL' | 'BYT' | 'NVA' | 'FLX' | 'LMA';

export type MiningAlgorithm =
  | 'Scrypt'
  | 'SHA-256'
  | 'GPU-MemHard'
  | 'Equihash'
  | 'RandomX';

export type MachineCategory = 'CPU' | 'GPU' | 'ASIC' | 'HYBRID';

export type PowerStatus = 'ONLINE' | 'OVERLOADED' | 'DISCONNECTED' | 'SHORTAGE';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'danger';

export type GameSpeed = 0 | 1 | 2 | 4;

export type GameLanguage = 'en' | 'fa';

export type NavSection =
  | 'room'
  | 'shop'
  | 'mining'
  | 'market'
  | 'staff'
  | 'traders'
  | 'payroll'
  | 'casino'
  | 'electricity'
  | 'inventory'
  | 'property'
  | 'vehicles'
  | 'survival'
  | 'settings';

export type ShopCategory =
  | 'machines'
  | 'racks'
  | 'workstations'
  | 'power_gen'
  | 'cooling'
  | 'room_upgrades'
  | 'decorations'
  | 'styles'
  | 'food';

export type PlaceableCategory =
  | 'rack'
  | 'cooling'
  | 'decoration'
  | 'workstation'
  | 'wall_decor'
  | 'yard_power'
  | 'yard_decor';

export type Rotation = 0 | 90 | 180 | 270;

export interface MachineDefinition {
  id: string;
  name: string;
  category: MachineCategory;
  description: string;
  price: number;
  hashrate: number;
  supportedAlgorithms: MiningAlgorithm[];
  hashrateByAlgorithm: Partial<Record<MiningAlgorithm, number>>;
  powerWatts: number;
  heatOutput: number;
  tempLimit: number;
  criticalTempLimit: number;
  efficiency: number;
  reliability: number;
  maxDurability: number;
  targetCoin: CryptoId;
  spriteKey: string;
  tier: number;
  rewardOnly?: boolean;
}

export interface RackDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  capacity: number;
  width: number;
  height: number;
  rotatable: boolean;
  spriteKey: string;
}

export type CoolingMountType = 'floor' | 'wall';

export interface CoolingDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  coolingPower: number;
  powerWatts: number;
  width: number;
  height: number;
  rotatable: boolean;
  mountType?: CoolingMountType;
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
  wallMounted?: boolean;
  outdoorOnly?: boolean;
  spriteKey: string;
}

export type WorkstationRoleCompatibility = 'technician' | 'trader' | 'any';

export interface WorkstationDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  width: number;
  height: number;
  rotatable: boolean;
  compatibleRole: WorkstationRoleCompatibility;
  efficiencyBonus: number;
  isAdvanced?: boolean;
  spriteKey: string;
}

export type PowerEquipmentType = 'solar' | 'wind' | 'diesel' | 'advanced_gen' | 'battery';

export interface PowerEquipmentDefinition {
  id: string;
  name: string;
  description: string;
  type: PowerEquipmentType;
  price: number;
  width: number;
  height: number;
  rotatable: boolean;
  outputWatts: number; // peak generation watts (0 for batteries)
  storageKwh?: number; // for batteries
  maxChargeWatts?: number;
  maxDischargeWatts?: number;
  roundTripEfficiency?: number;
  fuelCostPerHour?: number; // for diesel / advanced generators
  maintenancePerHour?: number;
  heatOutput?: number;
  noiseLevel?: number;
  requiredPropertyTier?: number;
  spriteKey: string;
}

export interface FloorStyleDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  tileA: string;
  tileB: string;
  seam: string;
  highlight: string;
  pattern: 'wood' | 'concrete' | 'tile' | 'patterned' | 'technical';
}

export interface WallpaperStyleDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  leftBase: number;
  leftTrim: number;
  rightBase: number;
  rightTrim: number;
  baseboard: number;
  cap: number;
  pattern: 'plain' | 'paneled' | 'brick' | 'tech';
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
  width: number;
  height: number;
  price: number;
  ambientTemp: number;
}

export type PropertyTierId =
  | 'starter_house'
  | 'large_house'
  | 'commercial_office'
  | 'industrial_warehouse'
  | 'corporate_campus';

export interface PropertyDefinition {
  id: PropertyTierId;
  tier: number;
  name: string;
  description: string;
  price: number;
  requiredLevel: number;
  defaultFloorDefId: string;
  expandFloorDefId: string;
  maxFloors: number;
  yardWidth: number;
  yardHeight: number;
  baseUtilityWatts: number;
  maxEquipmentCapacity: number;
  employeeCapacity: number;
  carSlots: number;
  hasHelipad: boolean;
  ambientTemp: number;
}

export type VehicleCategory = 'car' | 'helicopter';

export interface VehicleDefinition {
  id: string;
  name: string;
  description: string;
  category: VehicleCategory;
  price: number;
  requiredLevel: number;
  requiredPropertyTier: number;
  prestigeBonus: number;
  spriteKey: string;
}

export interface OwnedVehicle {
  instanceId: string;
  definitionId: string;
  category: VehicleCategory;
  purchasedPrice: number;
  purchasedAtMinutes: number;
  parkedPropertyId: string | null;
  parkedSlotIndex: number | null;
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
  volatility: number;
  baseBlockReward: number;
  blockReward: number;
  blockInterval: number;
  difficulty: number;
  networkHashrate: number;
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
  rewardMachineDefId?: string;
  difficulty?: 'easy' | 'medium' | 'hard' | 'legendary';
  iconKey: string;
}

export interface MachineInstance {
  instanceId: string;
  definitionId: string;
  enabled: boolean;
  durability: number;
  targetCoin: CryptoId;
  totalMined: number;
  poolFeeRate?: number;
  overheated?: boolean;
  purchasedPrice?: number;
  purchasedAtMinutes?: number;
  operatingHours?: number;
  repairsCount?: number;
}

export interface PlacedObject {
  instanceId: string;
  definitionId: string;
  category: PlaceableCategory;
  gridX: number;
  gridY: number;
  rotation: Rotation;
  // For racks:
  slots?: (string | null)[];
  // For cooling / power equipment:
  enabled?: boolean;
  // For workstations (1 employee per desk):
  assignedEmployeeId?: string | null;
  // For wall-mounted objects (wall_decor or wall cooling):
  wallSide?: 'left' | 'right';
  wallU?: number;
  wallZ?: number;
  // For resale tracking:
  purchasedPrice?: number;
  purchasedAtMinutes?: number;
  operatingHours?: number;
  repairsCount?: number;
}

export interface YardPlacedObject {
  instanceId: string;
  definitionId: string;
  category: 'yard_power' | 'yard_decor';
  gridX: number;
  gridY: number;
  rotation: Rotation;
  enabled: boolean;
  condition: number; // 0 - 100
  storedKwh?: number; // for batteries
  purchasedPrice: number;
  purchasedAtMinutes: number;
  operatingHours: number;
  repairsCount: number;
}

export interface ParkingSlotState {
  slotIndex: number;
  gridX: number;
  gridY: number;
  vehicleInstanceId: string | null;
}

export interface YardState {
  width: number;
  height: number;
  houseDoorX: number;
  houseDoorY: number;
  junctionX: number;
  junctionY: number;
  objects: YardPlacedObject[];
  parkingSlots: ParkingSlotState[];
  helipad: {
    gridX: number;
    gridY: number;
    helicopterInstanceId: string | null;
  } | null;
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
  temperature: number;
  upgrades: string[];
  floorStyleId?: string;
  wallpaperStyleId?: string;
}

export interface PropertyInstance {
  instanceId: string;
  definitionId: PropertyTierId;
  name: string;
  floors: FloorInstance[];
  activeFloorId: string;
  yard: YardState;
  utilityCapacityWatts: number;
  unlockedAtMinutes: number;
}

export interface InventoryItemRef {
  instanceId: string;
  definitionId: string;
  purchasedPrice?: number;
  purchasedAtMinutes?: number;
  operatingHours?: number;
  repairsCount?: number;
  condition?: number;
}

export interface InventoryState {
  racks: InventoryItemRef[];
  machines: MachineInstance[];
  cooling: InventoryItemRef[];
  decorations: InventoryItemRef[];
  workstations: InventoryItemRef[];
  wallDecor: InventoryItemRef[];
  yardPower: InventoryItemRef[];
  foods: Record<string, number>;
}

export type EmployeeRole = 'technician' | 'trader' | 'manager' | 'accountant';
export type CharacterSpriteVariant = 'it_tech' | 'cap_worker' | 'trader_suit' | 'manager' | 'accountant';
export type CharacterDirection = 'front' | 'back' | 'left' | 'right';
export type EmployeeAnimState = 'idle' | 'walk' | 'sit' | 'work' | 'repair' | 'trade';
export type EmployeeTaskType =
  | 'idle'
  | 'walking_to_desk'
  | 'walking_to_machine'
  | 'approaching_machine'
  | 'walking_to_power_equipment'
  | 'walking_to_panel'
  | 'repairing'
  | 'repairing_power'
  | 'resetting_breaker'
  | 'repair_complete'
  | 'returning_to_workstation'
  | 'working_at_desk'
  | 'trading';

export interface EmployeeWorkHistoryEntry {
  timestampMinutes: number;
  dateLabel: string;
  summary: string;
}

export interface EmployeeInstance {
  instanceId: string;
  name: string;
  role: EmployeeRole;
  spriteVariant: CharacterSpriteVariant;
  propertyId: string;
  floorId: string;
  workstationId: string | null;
  gridX: number;
  gridY: number;
  targetX: number;
  targetY: number;
  path: { x: number; y: number }[];
  facing: CharacterDirection;
  animState: EmployeeAnimState;
  taskType: EmployeeTaskType;
  targetMachineId: string | null;
  targetRackId: string | null;
  targetYardPowerId?: string | null;
  repairProgress: number; // 0 - 1
  skill: number; // 1..10
  repairSpeed: number; // points per hour
  moveSpeed: number; // tiles per sec
  efficiency: number; // multiplier
  experience: number;
  morale: number; // 0 - 100
  salaryMonthly: number;
  totalPaid: number;
  unpaidWages: number;
  hiredAtMinutes: number;
  history: EmployeeWorkHistoryEntry[];
}

export type TraderRiskProfile = 'conservative' | 'moderate' | 'balanced' | 'aggressive';
export type TraderMode = 'auto' | 'approval';

export interface TraderCandidate {
  id: string;
  name: string;
  spriteVariant: CharacterSpriteVariant;
  winRate: number; // percentage e.g. 42..72
  strategy: string;
  riskProfile: TraderRiskProfile;
  minCapital: number;
  commissionRate: number; // 0.03..0.12
  experienceLevel: number; // 1..5
  preferredCoins: CryptoId[];
  expectedFrequencyHours: number;
  maxDrawdownPct: number;
}

export interface TraderPendingApproval {
  id: string;
  traderId: string;
  coin: CryptoId;
  side: 'BUY' | 'SELL';
  amountUsdOrCoin: number;
  estimatedCostUsd: number;
  reason: string;
  riskNote: string;
  createdAtMinutes: number;
}

export interface TraderTradeLog {
  id: string;
  traderId: string;
  timestampMinutes: number;
  dateLabel: string;
  coin: CryptoId;
  side: 'BUY' | 'SELL';
  coinAmount: number;
  pricePerCoin: number;
  fee: number;
  totalUsd: number;
  realizedPnl: number;
  commissionPaid: number;
  mode: TraderMode;
}

export interface TraderProfile {
  employeeId: string;
  winRate: number;
  strategy: string;
  riskProfile: TraderRiskProfile;
  minCapital: number;
  commissionRate: number;
  allocatedCash: number;
  paused: boolean;
  mode: TraderMode;
  preferredCoins: CryptoId[];
  maxExposurePct: number;
  maxLossThresholdPct: number;
  peakEquityUsd: number;
  positions: Record<CryptoId, { amount: number; costBasisUsd: number }>;
  realizedPnl: number;
  collectedProfit?: number;
  totalCommissionsPaid: number;
  tradesCount: number;
  winsCount: number;
  lossesCount: number;
  nextTradeAtMinutes: number;
  pendingApprovals: TraderPendingApproval[];
  tradeLog: TraderTradeLog[];
}

export interface PayrollEmployeeDetail {
  employeeId: string;
  name: string;
  role: EmployeeRole;
  salary: number;
  paid: number;
  unpaid: number;
}

export interface PayrollRecord {
  id: string;
  month: number;
  year: number;
  timestampMinutes: number;
  dateLabel: string;
  totalSalaries: number;
  totalPaid: number;
  unpaidAmount: number;
  details: PayrollEmployeeDetail[];
}

export interface EquipmentSaleRecord {
  id: string;
  itemName: string;
  category: string;
  originalPrice: number;
  salePrice: number;
  depreciationPct: number;
  timestampMinutes: number;
  dateLabel: string;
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
  timestampMinutes: number;
  price: number;
}

export interface MarketEvent {
  id: string;
  title: string;
  description: string;
  titleKey?: string;
  descriptionKey?: string;
  coin: CryptoId | 'ALL';
  driftModifier: number;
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
  sentiment: number;
  momentum: number;
  netOrderFlow: number;
  networkHashrate: number;
}

export interface PortfolioPosition {
  costBasisUsd: number;
  avgEntryPrice: number;
  realizedPnlUsd: number;
  boughtAmount?: number;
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
  minute: number;
  hour: number;
  day: number;
  month: number;
  year: number;
  totalMinutes: number;
  speed: GameSpeed;
}

export type PlayerAvatarId =
  | 'avatar_male_1'
  | 'avatar_male_2'
  | 'avatar_male_3'
  | 'avatar_female_1'
  | 'avatar_female_2'
  | 'avatar_female_3';

export interface PlayerProfile {
  name: string;
  avatarId: PlayerAvatarId;
}

export interface RevenueBySource {
  mining: number;
  manualTrading: number;
  traders: number;
  assetSales: number;
  achievements: number;
  casino: number;
}

export interface ExpensesByCategory {
  hardware: number;
  electricity: number;
  payroll: number;
  commissions: number;
  repairs: number;
  properties: number;
  vehicles: number;
  foodAndMedical: number;
  other: number;
}

export interface PlayerStats {
  totalCoinsMined: Record<CryptoId, number>;
  totalCoinsSold: Record<CryptoId, number>;
  totalTrades: number;
  totalMoneyEarned: number;
  totalMoneySpent?: number;
  totalElectricityPaid: number;
  totalRealSecondsPlayed: number;
  totalMachinesPurchased: number;
  highestDailyRevenue: number;
  currentDayRevenue: number;
  totalSalariesPaid?: number;
  totalCommissionsPaid?: number;
  totalEquipmentSoldValue?: number;
  totalRepairsCompleted?: number;
  revenueBySource?: RevenueBySource;
  expensesByCategory?: ExpensesByCategory;
}

export interface AudioSettings {
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface GameNotification {
  id: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  timestampMinutes: number;
  read: boolean;
  titleKey?: string;
  titleVars?: Record<string, string | number>;
  messageKey?: string;
  messageVars?: Record<string, string | number>;
}

export interface TutorialState {
  active: boolean;
  step: number;
  completed: boolean;
}

export interface GameState {
  version: number;
  language: GameLanguage;
  profile: PlayerProfile;
  playerLevel: number;
  cash: number;
  hunger: number;
  health: number;
  time: GameTimeState;
  viewMode: 'interior' | 'yard';
  activePropertyId: string;
  properties: PropertyInstance[];
  activeFloorId: string;
  floors: FloorInstance[];
  inventory: InventoryState;
  machinesById: Record<string, MachineInstance>;
  wallets: Record<CryptoId, number>;
  electricity: {
    contractId: string;
    capacityWatts: number;
    utilityCapacityWatts: number;
    yardGenerationWatts: number;
    solarWatts: number;
    windWatts: number;
    dieselWatts: number;
    batteryDischargeWatts: number;
    batteryChargeWatts: number;
    batteryStoredKwh: number;
    batteryCapacityKwh: number;
    gridImportWatts: number;
    currentDemandWatts: number;
    status: PowerStatus;
    breakerTripped: boolean;
    disconnectedForUnpaidBill: boolean;
    loadSheddingActive: boolean;
    autoDispatchGenerators: boolean;
    currentMonthKwh: number;
    currentMonthGridImportKwh: number;
    currentMonthFuelCost: number;
    currentMonthMaintenanceCost: number;
    totalFuelSpent: number;
    reconnectionFeeDue: number;
  };
  bills: ElectricityBill[];
  employees: EmployeeInstance[];
  traders: Record<string, TraderProfile>;
  traderRecruitment: {
    candidates: TraderCandidate[];
    remainingSeconds: number;
    cycleCount: number;
  };
  payrollHistory: PayrollRecord[];
  lastPayrollMonth: number;
  lastPayrollYear: number;
  equipmentSales: EquipmentSaleRecord[];
  ownedFloorStyles: string[];
  ownedWallpapers: string[];
  vehicles: OwnedVehicle[];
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
