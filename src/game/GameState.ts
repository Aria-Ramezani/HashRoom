import {
  ELECTRICITY_CONFIG,
  EMPLOYEE_CONFIG,
  GAME_VERSION,
  MINING_CONFIG,
  STARTING_STATE,
} from '../data/balance';
import { CRYPTO_IDS, CRYPTO_MAP, CRYPTOCURRENCIES } from '../data/cryptocurrencies';
import { FLOOR_MAP } from '../data/floors';
import { MACHINE_MAP } from '../data/machines';
import { PROPERTY_MAP } from '../data/properties';
import type {
  CryptoId,
  CryptoMarketState,
  ExpensesByCategory,
  FloorInstance,
  GameState,
  MachineInstance,
  MarketPricePoint,
  ParkingSlotState,
  PlayerAvatarId,
  PortfolioPosition,
  PropertyDefinition,
  PropertyInstance,
  PropertyTierId,
  RevenueBySource,
  YardState,
} from '../types/game';

let idCounter = 0;

/**
 * Generates a unique, human-readable instance/transaction identifier.
 */
export function generateId(prefix: string): string {
  idCounter += 1;
  let randomPart = '';
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    randomPart = buf[0].toString(36).slice(0, 6);
  } else {
    randomPart = Math.random().toString(36).slice(2, 8);
  }
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${randomPart}`;
}

function createZeroCoinMap(): Record<CryptoId, number> {
  return {
    PIXEL: 0,
    BYTE: 0,
    NOVA: 0,
    FLUX: 0,
    LUMA: 0,
  };
}

function createInitialPortfolio(): Record<CryptoId, PortfolioPosition> {
  return {
    PIXEL: { costBasisUsd: 0, avgEntryPrice: 0, realizedPnlUsd: 0, boughtAmount: 0 },
    BYTE: { costBasisUsd: 0, avgEntryPrice: 0, realizedPnlUsd: 0, boughtAmount: 0 },
    NOVA: { costBasisUsd: 0, avgEntryPrice: 0, realizedPnlUsd: 0, boughtAmount: 0 },
    FLUX: { costBasisUsd: 0, avgEntryPrice: 0, realizedPnlUsd: 0, boughtAmount: 0 },
    LUMA: { costBasisUsd: 0, avgEntryPrice: 0, realizedPnlUsd: 0, boughtAmount: 0 },
  };
}

export function createZeroRevenueBySource(): RevenueBySource {
  return {
    mining: 0,
    manualTrading: 0,
    traders: 0,
    assetSales: 0,
    achievements: 0,
    casino: 0,
  };
}

export function createZeroExpensesByCategory(): ExpensesByCategory {
  return {
    hardware: 0,
    electricity: 0,
    payroll: 0,
    commissions: 0,
    repairs: 0,
    properties: 0,
    vehicles: 0,
    foodAndMedical: 0,
    other: 0,
  };
}

export const VALID_AVATAR_IDS: PlayerAvatarId[] = [
  'avatar_male_1',
  'avatar_male_2',
  'avatar_male_3',
  'avatar_female_1',
  'avatar_female_2',
  'avatar_female_3',
];

/**
 * Creates a YardState tailored to a PropertyDefinition, including parking bays,
 * electrical distribution junction, house entrance, and helipad (for tiers 4 & 5).
 */
export function createYardForProperty(def: PropertyDefinition): YardState {
  const parkingSlots: ParkingSlotState[] = [];
  for (let i = 0; i < def.carSlots; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    parkingSlots.push({
      slotIndex: i,
      gridX: 1 + col * 3,
      gridY: Math.max(1, def.yardHeight - 3 - row * 3),
      vehicleInstanceId: null,
    });
  }

  return {
    width: def.yardWidth,
    height: def.yardHeight,
    houseDoorX: 1,
    houseDoorY: 0,
    junctionX: 3,
    junctionY: 0,
    objects: [],
    parkingSlots,
    helipad: def.hasHelipad
      ? {
          gridX: Math.max(4, def.yardWidth - 5),
          gridY: Math.max(2, def.yardHeight - 5),
          helicopterInstanceId: null,
        }
      : null,
  };
}

/**
 * Builds 48 hours of deterministic-feeling historical price points ending at initialPrice.
 */
function buildInitialMarketHistory(
  initialPrice: number,
  minPrice: number,
  maxPrice: number,
  volatility: number,
  seedOffset: number,
): { history: MarketPricePoint[]; previousDayPrice: number } {
  const hours = 48;
  const points: MarketPricePoint[] = [];

  const prices = new Array<number>(hours + 1);
  prices[hours] = initialPrice;

  for (let i = hours - 1; i >= 0; i -= 1) {
    const wave =
      Math.sin((i + seedOffset) * 0.45) * 0.55 +
      Math.cos((i + seedOffset * 2) * 0.23) * 0.45;
    const stepChange = wave * volatility * 0.65;
    const nextPrice = prices[i + 1] * Math.exp(-stepChange);
    prices[i] = Number(
      Math.min(maxPrice, Math.max(minPrice, nextPrice)).toFixed(4),
    );
  }

  for (let i = 0; i <= hours; i += 1) {
    points.push({
      timestampMinutes: (i - hours) * 60,
      price: prices[i],
    });
  }

  const previousDayPrice = prices[hours - 24] ?? initialPrice;
  return { history: points, previousDayPrice };
}

function createInitialMarket(): Record<CryptoId, CryptoMarketState> {
  const market = {} as Record<CryptoId, CryptoMarketState>;

  CRYPTOCURRENCIES.forEach((crypto, idx) => {
    const { history, previousDayPrice } = buildInitialMarketHistory(
      crypto.initialPrice,
      crypto.minPrice,
      crypto.maxPrice,
      crypto.volatility,
      (idx + 1) * 7,
    );

    market[crypto.id] = {
      id: crypto.id,
      currentPrice: crypto.initialPrice,
      previousDayPrice,
      history,
      difficultyMultiplier: crypto.difficulty,
      marketCap: crypto.initialMarketCap,
      circulatingSupply: crypto.circulatingSupply,
      volume24h: crypto.initialVolume24h,
      sentiment: 0,
      momentum: 0,
      netOrderFlow: 0,
      networkHashrate: crypto.networkHashrate,
    };
  });

  return market;
}

/**
 * Creates a fresh GameState for a new campaign.
 */
export function createInitialGameState(): GameState {
  const starterPropDef = PROPERTY_MAP.starter_house;
  const starterFloorDef = FLOOR_MAP[starterPropDef.defaultFloorDefId];
  const starterMachineDef = MACHINE_MAP.minihash_100;

  const starterMachineId = generateId('mach');
  const starterMachine: MachineInstance = {
    instanceId: starterMachineId,
    definitionId: starterMachineDef.id,
    enabled: true,
    durability: starterMachineDef.maxDurability,
    targetCoin: starterMachineDef.targetCoin,
    totalMined: 0,
    poolFeeRate: MINING_CONFIG.defaultPoolFeeRate,
    overheated: false,
    purchasedPrice: starterMachineDef.price,
    purchasedAtMinutes: 0,
    operatingHours: 0,
    repairsCount: 0,
  };

  const starterRackId = generateId('rack');
  const deskId = generateId('deco');
  const chairId = generateId('deco');

  const starterFloor: FloorInstance = {
    instanceId: generateId('floor'),
    definitionId: starterFloorDef.id,
    name: starterFloorDef.name,
    width: starterFloorDef.width,
    height: starterFloorDef.height,
    doorX: 0,
    doorY: 4,
    panelX: 0,
    panelY: 1,
    objects: [
      {
        instanceId: starterRackId,
        definitionId: 'basic_shelf',
        category: 'rack',
        gridX: 2,
        gridY: 1,
        rotation: 0,
        slots: [starterMachineId, null],
        purchasedPrice: 250,
        purchasedAtMinutes: 0,
        operatingHours: 0,
        repairsCount: 0,
      },
      {
        instanceId: deskId,
        definitionId: 'desk',
        category: 'decoration',
        gridX: 8,
        gridY: 5,
        rotation: 0,
        purchasedPrice: 140,
        purchasedAtMinutes: 0,
      },
      {
        instanceId: chairId,
        definitionId: 'chair',
        category: 'decoration',
        gridX: 8,
        gridY: 6,
        rotation: 0,
        purchasedPrice: 80,
        purchasedAtMinutes: 0,
      },
    ],
    temperature: starterFloorDef.ambientTemp,
    upgrades: [],
    floorStyleId: 'classic_wood',
    wallpaperStyleId: 'light_neutral',
  };

  const starterProperty: PropertyInstance = {
    instanceId: generateId('prop'),
    definitionId: 'starter_house',
    name: starterPropDef.name,
    floors: [starterFloor],
    activeFloorId: starterFloor.instanceId,
    yard: createYardForProperty(starterPropDef),
    utilityCapacityWatts: ELECTRICITY_CONFIG.baseUtilityCapacityWatts,
    unlockedAtMinutes: 0,
  };

  return {
    version: GAME_VERSION,
    language: 'en',
    profile: {
      name: 'Commander',
      avatarId: 'avatar_male_1',
    },
    playerLevel: 1,
    cash: STARTING_STATE.cash,
    hunger: STARTING_STATE.hunger,
    health: STARTING_STATE.health,
    time: {
      minute: 0,
      hour: 8,
      day: 1,
      month: 1,
      year: 1,
      totalMinutes: 0,
      speed: 1,
    },
    viewMode: 'interior',
    activePropertyId: starterProperty.instanceId,
    properties: [starterProperty],
    activeFloorId: starterFloor.instanceId,
    floors: starterProperty.floors,
    inventory: {
      racks: [],
      machines: [],
      cooling: [],
      decorations: [],
      workstations: [],
      wallDecor: [],
      yardPower: [],
      foods: {
        instant_noodles: 1,
      },
    },
    machinesById: {
      [starterMachineId]: starterMachine,
    },
    wallets: createZeroCoinMap(),
    electricity: {
      contractId: STARTING_STATE.contractId,
      capacityWatts: starterProperty.utilityCapacityWatts,
      utilityCapacityWatts: starterProperty.utilityCapacityWatts,
      yardGenerationWatts: 0,
      solarWatts: 0,
      windWatts: 0,
      dieselWatts: 0,
      batteryDischargeWatts: 0,
      batteryChargeWatts: 0,
      batteryStoredKwh: 0,
      batteryCapacityKwh: 0,
      gridImportWatts: starterMachineDef.powerWatts,
      currentDemandWatts: starterMachineDef.powerWatts,
      status: 'ONLINE',
      breakerTripped: false,
      disconnectedForUnpaidBill: false,
      loadSheddingActive: false,
      autoDispatchGenerators: true,
      currentMonthKwh: 0,
      currentMonthGridImportKwh: 0,
      currentMonthFuelCost: 0,
      currentMonthMaintenanceCost: 0,
      totalFuelSpent: 0,
      reconnectionFeeDue: 0,
    },
    bills: [],
    employees: [],
    traders: {},
    traderRecruitment: {
      candidates: [],
      remainingSeconds: EMPLOYEE_CONFIG.traderRefreshIntervalSeconds,
      cycleCount: 0,
    },
    payrollHistory: [],
    lastPayrollMonth: 1,
    lastPayrollYear: 1,
    equipmentSales: [],
    ownedFloorStyles: ['classic_wood'],
    ownedWallpapers: ['light_neutral'],
    vehicles: [],
    market: createInitialMarket(),
    portfolio: createInitialPortfolio(),
    activeMarketEvents: [],
    transactions: [],
    achievementsUnlocked: [],
    stats: {
      totalCoinsMined: createZeroCoinMap(),
      totalCoinsSold: createZeroCoinMap(),
      totalTrades: 0,
      totalMoneyEarned: 0,
      totalMoneySpent: 0,
      totalElectricityPaid: 0,
      totalRealSecondsPlayed: 0,
      totalMachinesPurchased: 1,
      highestDailyRevenue: 0,
      currentDayRevenue: 0,
      totalSalariesPaid: 0,
      totalCommissionsPaid: 0,
      totalEquipmentSoldValue: 0,
      totalRepairsCompleted: 0,
      revenueBySource: createZeroRevenueBySource(),
      expensesByCategory: createZeroExpensesByCategory(),
    },
    audio: {
      musicVolume: 0.45,
      sfxVolume: 0.7,
      muted: false,
    },
    tutorial: {
      active: true,
      step: 0,
      completed: false,
    },
    notifications: [],
    hasStarted: false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function migrateCoinId(coin: unknown): CryptoId {
  if (coin === 'HASH') return 'BYTE';
  if (
    coin === 'PIXEL' ||
    coin === 'BYTE' ||
    coin === 'NOVA' ||
    coin === 'FLUX' ||
    coin === 'LUMA'
  ) {
    return coin;
  }
  return 'PIXEL';
}

function migrateCoinNumberMap(
  rawMap: unknown,
  fallback: Record<CryptoId, number>,
): Record<CryptoId, number> {
  const result = { ...fallback };
  if (!isRecord(rawMap)) return result;

  if (isFiniteNumber(rawMap.HASH) && !isFiniteNumber(rawMap.BYTE)) {
    result.BYTE = Math.max(0, rawMap.HASH);
  }
  for (const coin of CRYPTO_IDS) {
    if (isFiniteNumber(rawMap[coin])) {
      result[coin] = Math.max(0, rawMap[coin] as number);
    }
  }
  return result;
}

/**
 * Validates a parsed save payload and migrates older versions when possible.
 * Preserves v1 saves cleanly by migrating them into Property 1 (Starter House) + Yard.
 */
export function validateAndMigrateState(raw: unknown): GameState | null {
  if (!isRecord(raw)) return null;

  if (
    !isFiniteNumber(raw.version) ||
    !isFiniteNumber(raw.cash) ||
    !isFiniteNumber(raw.hunger) ||
    !isFiniteNumber(raw.health) ||
    !isRecord(raw.time) ||
    !Array.isArray(raw.floors) ||
    raw.floors.length === 0 ||
    typeof raw.activeFloorId !== 'string' ||
    !isRecord(raw.inventory) ||
    !isRecord(raw.machinesById) ||
    !isRecord(raw.electricity) ||
    !isRecord(raw.wallets) ||
    !isRecord(raw.market)
  ) {
    return null;
  }

  const time = raw.time;
  if (
    !isFiniteNumber(time.minute) ||
    !isFiniteNumber(time.hour) ||
    !isFiniteNumber(time.day) ||
    !isFiniteNumber(time.month) ||
    !isFiniteNumber(time.year) ||
    !isFiniteNumber(time.totalMinutes)
  ) {
    return null;
  }

  const hasPixel =
    isFiniteNumber(raw.wallets.PIXEL) &&
    isRecord(raw.market.PIXEL) &&
    isFiniteNumber(raw.market.PIXEL.currentPrice);
  const hasNova =
    isFiniteNumber(raw.wallets.NOVA) &&
    isRecord(raw.market.NOVA) &&
    isFiniteNumber(raw.market.NOVA.currentPrice);
  const hasByteOrHash =
    (isFiniteNumber(raw.wallets.BYTE) &&
      isRecord(raw.market.BYTE) &&
      isFiniteNumber(raw.market.BYTE.currentPrice)) ||
    (isFiniteNumber(raw.wallets.HASH) &&
      isRecord(raw.market.HASH) &&
      isFiniteNumber(raw.market.HASH.currentPrice));

  if (!hasPixel || !hasNova || !hasByteOrHash) {
    return null;
  }

  for (const floor of raw.floors) {
    if (
      !isRecord(floor) ||
      typeof floor.instanceId !== 'string' ||
      typeof floor.definitionId !== 'string' ||
      !isFiniteNumber(floor.width) ||
      !isFiniteNumber(floor.height) ||
      !Array.isArray(floor.objects) ||
      !isFiniteNumber(floor.temperature)
    ) {
      return null;
    }
  }

  const base = createInitialGameState();
  const state = raw as unknown as GameState;
  const wallets = migrateCoinNumberMap(raw.wallets, base.wallets);

  const rawMarket = raw.market as Record<string, unknown>;
  const market = {} as Record<CryptoId, CryptoMarketState>;
  for (const coin of CRYPTO_IDS) {
    const def = CRYPTO_MAP[coin];
    const source =
      coin === 'BYTE' && !isRecord(rawMarket.BYTE) && isRecord(rawMarket.HASH)
        ? rawMarket.HASH
        : rawMarket[coin];

    if (isRecord(source) && isFiniteNumber(source.currentPrice)) {
      const baseCoin = base.market[coin];
      market[coin] = {
        id: coin,
        currentPrice: Math.min(
          def.maxPrice,
          Math.max(def.minPrice, source.currentPrice),
        ),
        previousDayPrice: isFiniteNumber(source.previousDayPrice)
          ? source.previousDayPrice
          : source.currentPrice,
        history: Array.isArray(source.history)
          ? (source.history as MarketPricePoint[])
          : baseCoin.history,
        difficultyMultiplier: isFiniteNumber(source.difficultyMultiplier)
          ? source.difficultyMultiplier
          : def.difficulty,
        marketCap: isFiniteNumber(source.marketCap)
          ? source.marketCap
          : source.currentPrice * def.circulatingSupply,
        circulatingSupply: isFiniteNumber(source.circulatingSupply)
          ? source.circulatingSupply
          : def.circulatingSupply,
        volume24h: isFiniteNumber(source.volume24h)
          ? source.volume24h
          : def.initialVolume24h,
        sentiment: isFiniteNumber(source.sentiment) ? source.sentiment : 0,
        momentum: isFiniteNumber(source.momentum) ? source.momentum : 0,
        netOrderFlow: isFiniteNumber(source.netOrderFlow)
          ? source.netOrderFlow
          : 0,
        networkHashrate: isFiniteNumber(source.networkHashrate)
          ? source.networkHashrate
          : def.networkHashrate,
      };
    } else {
      market[coin] = base.market[coin];
    }
  }

  const portfolio = createInitialPortfolio();
  if (isRecord(raw.portfolio)) {
    for (const coin of CRYPTO_IDS) {
      const source =
        coin === 'BYTE' &&
        !isRecord(raw.portfolio.BYTE) &&
        isRecord(raw.portfolio.HASH)
          ? raw.portfolio.HASH
          : raw.portfolio[coin];
      if (isRecord(source)) {
        portfolio[coin] = {
          costBasisUsd: isFiniteNumber(source.costBasisUsd)
            ? Math.max(0, source.costBasisUsd)
            : 0,
          avgEntryPrice: isFiniteNumber(source.avgEntryPrice)
            ? Math.max(0, source.avgEntryPrice)
            : 0,
          realizedPnlUsd: isFiniteNumber(source.realizedPnlUsd)
            ? source.realizedPnlUsd
            : 0,
          boughtAmount: isFiniteNumber(source.boughtAmount)
            ? Math.max(0, source.boughtAmount)
            : 0,
        };
      }
    }
  }

  const machinesById: Record<string, MachineInstance> = {};
  for (const [id, m] of Object.entries(state.machinesById)) {
    if (!m) continue;
    const mDef = MACHINE_MAP[m.definitionId];
    machinesById[id] = {
      ...m,
      targetCoin: migrateCoinId(m.targetCoin),
      poolFeeRate: isFiniteNumber(m.poolFeeRate)
        ? m.poolFeeRate
        : MINING_CONFIG.defaultPoolFeeRate,
      overheated: Boolean(m.overheated),
      purchasedPrice: isFiniteNumber(m.purchasedPrice) ? m.purchasedPrice : (mDef?.price ?? 0),
      purchasedAtMinutes: isFiniteNumber(m.purchasedAtMinutes) ? m.purchasedAtMinutes : 0,
      operatingHours: isFiniteNumber(m.operatingHours) ? m.operatingHours : 0,
      repairsCount: isFiniteNumber(m.repairsCount) ? m.repairsCount : 0,
    };
  }

  const inventoryMachines = Array.isArray(state.inventory.machines)
    ? state.inventory.machines.map((m) => machinesById[m.instanceId] ?? {
        ...m,
        targetCoin: migrateCoinId(m.targetCoin),
      })
    : [];

  const activeMarketEvents = Array.isArray(state.activeMarketEvents)
    ? state.activeMarketEvents.map((ev) => ({
        ...ev,
        coin: (ev.coin === 'ALL' ? 'ALL' : migrateCoinId(ev.coin)) as
          | CryptoId
          | 'ALL',
      }))
    : [];

  const transactions = Array.isArray(state.transactions)
    ? state.transactions.map((tx) => ({
        ...tx,
        coin: migrateCoinId(tx.coin),
      }))
    : [];

  const rawStats = isRecord(raw.stats) ? raw.stats : {};

  // Migrate properties (wrap legacy v1 floors into Starter House if missing)
  let properties: PropertyInstance[] = Array.isArray(raw.properties) && raw.properties.length > 0
    ? (raw.properties as PropertyInstance[])
    : [];

  if (properties.length === 0) {
    const starterPropDef = PROPERTY_MAP.starter_house;
    const migratedFloors: FloorInstance[] = state.floors.map((f) => ({
      ...f,
      floorStyleId: f.floorStyleId ?? (f.definitionId === 'starter_room' ? 'classic_wood' : 'industrial_concrete'),
      wallpaperStyleId: f.wallpaperStyleId ?? (f.definitionId === 'starter_room' ? 'light_neutral' : 'dark_industrial'),
    }));
    const validActiveFloor = migratedFloors.some((f) => f.instanceId === state.activeFloorId)
      ? state.activeFloorId
      : migratedFloors[0].instanceId;

    properties = [
      {
        instanceId: base.activePropertyId,
        definitionId: 'starter_house',
        name: starterPropDef.name,
        floors: migratedFloors,
        activeFloorId: validActiveFloor,
        yard: createYardForProperty(starterPropDef),
        utilityCapacityWatts: isFiniteNumber(state.electricity.utilityCapacityWatts)
          ? state.electricity.utilityCapacityWatts
          : ELECTRICITY_CONFIG.baseUtilityCapacityWatts,
        unlockedAtMinutes: 0,
      },
    ];
  } else {
    properties = properties.map((p) => {
      const def = PROPERTY_MAP[p.definitionId as PropertyTierId] ?? PROPERTY_MAP.starter_house;
      const pFloors = Array.isArray(p.floors) && p.floors.length > 0 ? p.floors : base.floors;
      return {
        ...p,
        floors: pFloors.map((f) => ({
          ...f,
          floorStyleId: f.floorStyleId ?? 'classic_wood',
          wallpaperStyleId: f.wallpaperStyleId ?? 'light_neutral',
        })),
        activeFloorId: pFloors.some((f) => f.instanceId === p.activeFloorId)
          ? p.activeFloorId
          : pFloors[0].instanceId,
        yard: p.yard ?? createYardForProperty(def),
        utilityCapacityWatts: isFiniteNumber(p.utilityCapacityWatts)
          ? p.utilityCapacityWatts
          : def.baseUtilityWatts,
        unlockedAtMinutes: isFiniteNumber(p.unlockedAtMinutes) ? p.unlockedAtMinutes : 0,
      };
    });
  }

  const activeProp =
    properties.find((p) => p.instanceId === raw.activePropertyId) ?? properties[0];

  const activeFloorId = activeProp.floors.some((f) => f.instanceId === state.activeFloorId)
    ? state.activeFloorId
    : activeProp.activeFloorId;
  activeProp.activeFloorId = activeFloorId;

  const rawElec = raw.electricity as Record<string, unknown>;
  const utilityWatts = isFiniteNumber(rawElec.utilityCapacityWatts)
    ? rawElec.utilityCapacityWatts
    : activeProp.utilityCapacityWatts;

  const rawProfile = isRecord(raw.profile) ? raw.profile : {};
  const rawAvatar =
    typeof rawProfile.avatarId === 'string' &&
    (VALID_AVATAR_IDS as string[]).includes(rawProfile.avatarId)
      ? (rawProfile.avatarId as PlayerAvatarId)
      : 'avatar_male_1';

  return {
    ...base,
    ...state,
    version: GAME_VERSION,
    language: raw.language === 'fa' ? 'fa' : 'en',
    profile: {
      name:
        typeof rawProfile.name === 'string' && rawProfile.name.trim().length > 0
          ? rawProfile.name.trim().slice(0, 24)
          : base.profile.name,
      avatarId: rawAvatar,
    },
    playerLevel: isFiniteNumber(raw.playerLevel) ? Math.max(1, raw.playerLevel) : 1,
    cash: Math.max(0, state.cash),
    viewMode: raw.viewMode === 'yard' ? 'yard' : 'interior',
    activePropertyId: activeProp.instanceId,
    properties,
    activeFloorId,
    floors: activeProp.floors,
    hunger: Math.max(0, Math.min(100, state.hunger)),
    health: Math.max(0, Math.min(100, state.health)),
    machinesById,
    wallets,
    market,
    portfolio,
    electricity: {
      ...base.electricity,
      ...state.electricity,
      utilityCapacityWatts: utilityWatts,
      capacityWatts: isFiniteNumber(state.electricity.capacityWatts)
        ? state.electricity.capacityWatts
        : utilityWatts,
      autoDispatchGenerators:
        typeof rawElec.autoDispatchGenerators === 'boolean'
          ? rawElec.autoDispatchGenerators
          : true,
    },
    inventory: {
      racks: Array.isArray(state.inventory.racks) ? state.inventory.racks : [],
      machines: inventoryMachines,
      cooling: Array.isArray(state.inventory.cooling) ? state.inventory.cooling : [],
      decorations: Array.isArray(state.inventory.decorations) ? state.inventory.decorations : [],
      workstations: Array.isArray(state.inventory.workstations) ? state.inventory.workstations : [],
      wallDecor: Array.isArray(state.inventory.wallDecor) ? state.inventory.wallDecor : [],
      yardPower: Array.isArray(state.inventory.yardPower) ? state.inventory.yardPower : [],
      foods: isRecord(state.inventory.foods)
        ? (state.inventory.foods as Record<string, number>)
        : {},
    },
    employees: Array.isArray(raw.employees) ? (raw.employees as GameState['employees']) : [],
    traders: isRecord(raw.traders) ? (raw.traders as GameState['traders']) : {},
    traderRecruitment: isRecord(raw.traderRecruitment)
      ? {
          candidates: Array.isArray(raw.traderRecruitment.candidates)
            ? (raw.traderRecruitment.candidates as GameState['traderRecruitment']['candidates'])
            : [],
          remainingSeconds: isFiniteNumber(raw.traderRecruitment.remainingSeconds)
            ? raw.traderRecruitment.remainingSeconds
            : EMPLOYEE_CONFIG.traderRefreshIntervalSeconds,
          cycleCount: isFiniteNumber(raw.traderRecruitment.cycleCount)
            ? raw.traderRecruitment.cycleCount
            : 0,
        }
      : base.traderRecruitment,
    payrollHistory: Array.isArray(raw.payrollHistory)
      ? (raw.payrollHistory as GameState['payrollHistory'])
      : [],
    lastPayrollMonth: isFiniteNumber(raw.lastPayrollMonth)
      ? raw.lastPayrollMonth
      : state.time.month,
    lastPayrollYear: isFiniteNumber(raw.lastPayrollYear)
      ? raw.lastPayrollYear
      : state.time.year,
    equipmentSales: Array.isArray(raw.equipmentSales)
      ? (raw.equipmentSales as GameState['equipmentSales'])
      : [],
    ownedFloorStyles: Array.isArray(raw.ownedFloorStyles)
      ? (raw.ownedFloorStyles as string[])
      : ['classic_wood'],
    ownedWallpapers: Array.isArray(raw.ownedWallpapers)
      ? (raw.ownedWallpapers as string[])
      : ['light_neutral'],
    vehicles: Array.isArray(raw.vehicles)
      ? (raw.vehicles as GameState['vehicles'])
      : [],
    bills: Array.isArray(state.bills) ? state.bills : [],
    activeMarketEvents,
    transactions,
    achievementsUnlocked: Array.isArray(state.achievementsUnlocked)
      ? state.achievementsUnlocked
      : [],
    notifications: Array.isArray(state.notifications) ? state.notifications : [],
    stats: {
      ...base.stats,
      ...(rawStats as Partial<GameState['stats']>),
      totalCoinsMined: migrateCoinNumberMap(
        rawStats.totalCoinsMined,
        base.stats.totalCoinsMined,
      ),
      totalCoinsSold: migrateCoinNumberMap(
        rawStats.totalCoinsSold,
        base.stats.totalCoinsSold,
      ),
      totalMoneySpent: isFiniteNumber(rawStats.totalMoneySpent)
        ? Math.max(0, rawStats.totalMoneySpent)
        : 0,
      revenueBySource: {
        ...createZeroRevenueBySource(),
        ...(isRecord(rawStats.revenueBySource)
          ? (rawStats.revenueBySource as Partial<RevenueBySource>)
          : {}),
      },
      expensesByCategory: {
        ...createZeroExpensesByCategory(),
        ...(isRecord(rawStats.expensesByCategory)
          ? (rawStats.expensesByCategory as Partial<ExpensesByCategory>)
          : {}),
      },
    },
    audio: {
      ...base.audio,
      ...(isRecord(raw.audio) ? (raw.audio as Partial<GameState['audio']>) : {}),
    },
    tutorial: {
      ...base.tutorial,
      ...(isRecord(raw.tutorial)
        ? (raw.tutorial as Partial<GameState['tutorial']>)
        : {}),
    },
  };
}
