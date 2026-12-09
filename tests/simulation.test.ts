import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ELECTRICITY_CONFIG,
  MARKET_CONFIG,
  MINING_CONFIG,
  SURVIVAL_CONFIG,
  TEMPERATURE_CONFIG,
} from '../src/data/balance';
import { CRYPTO_IDS, CRYPTO_MAP } from '../src/data/cryptocurrencies';
import { FLOOR_MAP, CONTRACT_MAP } from '../src/data/floors';
import { FOOD_MAP } from '../src/data/foods';
import { MACHINE_MAP, MACHINES } from '../src/data/machines';
import { RACK_MAP } from '../src/data/racks';
import { eventBus } from '../src/game/EventBus';
import {
  createInitialGameState,
  validateAndMigrateState,
} from '../src/game/GameState';
import {
  checkOverdueBills,
  generateMonthlyBill,
  payBill,
  reconnectPower,
} from '../src/systems/BillingSystem';
import {
  evaluatePowerStatus,
  recalculatePowerDemand,
  resetBreaker,
  upgradeContract,
} from '../src/systems/ElectricitySystem';
import { consumeFood, tickHunger } from '../src/systems/HungerSystem';
import {
  buyCooling,
  buyDecoration,
  buyFood,
  buyMachine,
  buyRack,
} from '../src/systems/InventorySystem';
import {
  buyCrypto,
  estimateTradeImpact,
  getCoinPnl,
  getPortfolioPnlSummary,
  getPortfolioValue,
  getTotalBusinessValue,
  sellCrypto,
  tickMarket,
} from '../src/systems/MarketSystem';
import {
  getMachineAlgorithmHashrate,
  getMiningSummary,
  isCoinSupportedByMachine,
  repairMachine,
  setMachineCoin,
  setMachinePoolFee,
  tickMining,
  toggleMachine,
} from '../src/systems/MiningSystem';
import {
  canPlaceObject,
  getObjectFootprint,
  installMachineInRack,
  movePlacedObject,
  placeFromInventory,
} from '../src/systems/PlacementSystem';
import {
  buyFloor,
  buyRoomUpgrade,
  switchFloor,
} from '../src/systems/PropertySystem';
import { exportSaveJson, importSaveJson } from '../src/systems/SaveSystem';
import { stepSimulation } from '../src/systems/SimulationEngine';
import { getTemperatureEfficiencyMultiplier } from '../src/systems/TemperatureSystem';
import type { GameState } from '../src/types/game';

describe('HASHROOM Core Simulation', () => {
  let state: GameState;

  beforeEach(() => {
    eventBus.clear();
    state = createInitialGameState();
  });

  // -------------------------------------------------------------------------
  // 1. Mining production calculations
  // -------------------------------------------------------------------------
  describe('1. Mining production calculations', () => {
    it('calculates active vs disabled machines and toggles power demand', () => {
      const initialSummary = getMiningSummary(state);
      expect(initialSummary.activeMachines).toBe(1);
      expect(initialSummary.disabledMachines).toBe(0);
      expect(initialSummary.productionPerHour.PIXEL).toBeGreaterThan(0);

      const starterMachineId = Object.keys(state.machinesById)[0];
      expect(toggleMachine(state, starterMachineId)).toBe(true);

      const disabledSummary = getMiningSummary(state);
      expect(disabledSummary.activeMachines).toBe(0);
      expect(disabledSummary.disabledMachines).toBe(1);
      expect(disabledSummary.totalHashrate).toBe(0);
      expect(disabledSummary.productionPerHour.PIXEL).toBe(0);
      expect(state.electricity.currentDemandWatts).toBe(0);

      // Disabled machine produces nothing during tickMining
      tickMining(state, 2);
      expect(state.wallets.PIXEL).toBe(0);
      expect(state.stats.totalCoinsMined.PIXEL).toBe(0);
    });

    it('reduces effective hashrate with durability loss and stops at 0 durability', () => {
      const starterMachineId = Object.keys(state.machinesById)[0];
      const machine = state.machinesById[starterMachineId];
      const def = MACHINE_MAP[machine.definitionId];

      const fullSummary = getMiningSummary(state);
      machine.durability = 50;
      const halfDurabilitySummary = getMiningSummary(state);

      // Formula: 0.4 + 0.6 * (durability / 100) => 1.0 at 100%, 0.7 at 50%
      expect(halfDurabilitySummary.totalHashrate).toBeCloseTo(
        fullSummary.totalHashrate * 0.7,
        6,
      );

      // Force durability to nearly 0 and tick to break it
      machine.durability = 0.001;
      tickMining(state, 1);
      expect(machine.durability).toBe(0);
      expect(machine.enabled).toBe(false);
      expect(state.electricity.currentDemandWatts).toBe(0);

      // Cannot re-enable broken machine until repaired
      expect(toggleMachine(state, starterMachineId)).toBe(false);

      // Repair restores durability and deducts cash
      state.cash = 1000;
      const repairRes = repairMachine(state, starterMachineId);
      expect(repairRes.ok).toBe(true);
      expect(repairRes.cost).toBe(
        Math.ceil(def.maxDurability * MINING_CONFIG.repairCostPerPoint),
      );
      expect(machine.durability).toBe(def.maxDurability);
      expect(state.cash).toBe(1000 - (repairRes.cost ?? 0));
    });

    it('scales mining efficiency with room temperature and triggers thermal throttling/shutdown', () => {
      const floor = state.floors[0];
      floor.temperature = TEMPERATURE_CONFIG.optimalMaxTemp; // 45°C
      expect(getTemperatureEfficiencyMultiplier(45)).toBe(1.0);
      const optimalSummary = getMiningSummary(state);

      // Warm room (70°C, below minihash_100 tempLimit of 72°C)
      floor.temperature = 70;
      const warmMult = getTemperatureEfficiencyMultiplier(70);
      const warmSummary = getMiningSummary(state);
      expect(warmSummary.totalHashrate).toBeCloseTo(
        optimalSummary.totalHashrate * warmMult,
        6,
      );
      expect(warmSummary.productionPerHour.PIXEL).toBeCloseTo(
        optimalSummary.productionPerHour.PIXEL * warmMult,
        6,
      );

      // Above criticalTempLimit (88°C) -> 0 hashrate and thermal shutdown on tick
      floor.temperature = TEMPERATURE_CONFIG.maxRoomTemp; // 90°C
      const criticalSummary = getMiningSummary(state);
      expect(criticalSummary.totalHashrate).toBe(0);
      tickMining(state, 1);
      const starterMachineId = Object.keys(state.machinesById)[0];
      expect(state.machinesById[starterMachineId].enabled).toBe(false);
    });

    it('stops mining completely when power is OVERLOADED or DISCONNECTED', () => {
      state.electricity.status = 'OVERLOADED';
      expect(getMiningSummary(state).productionPerHour.PIXEL).toBe(0);
      tickMining(state, 5);
      expect(state.wallets.PIXEL).toBe(0);

      state.electricity.status = 'DISCONNECTED';
      expect(getMiningSummary(state).productionPerHour.PIXEL).toBe(0);
      tickMining(state, 5);
      expect(state.wallets.PIXEL).toBe(0);
    });

    it('produces exact expected coins with no duplicate income across ticks', () => {
      const starterMachineId = Object.keys(state.machinesById)[0];
      const machine = state.machinesById[starterMachineId];
      const def = MACHINE_MAP[machine.definitionId];
      const cryptoDef = CRYPTO_MAP[machine.targetCoin];

      const poolFeeRate = machine.poolFeeRate ?? MINING_CONFIG.defaultPoolFeeRate;
      const expectedPerHour =
        ((def.hashrate *
          def.efficiency *
          1.0 *
          1.0 *
          cryptoDef.baseBlockReward) /
          (cryptoDef.difficulty * state.market.PIXEL.difficultyMultiplier)) *
        (1 - poolFeeRate);

      tickMining(state, 1);

      expect(state.wallets.PIXEL).toBeCloseTo(expectedPerHour, 8);
      expect(machine.totalMined).toBeCloseTo(expectedPerHour, 8);
      expect(state.stats.totalCoinsMined.PIXEL).toBeCloseTo(expectedPerHour, 8);

      // Switching target coin to supported LUMA (RandomX) directs subsequent mining without duplicating PIXEL
      // Unsupported BYTE (SHA-256) on MiniHash 100 is rejected
      const pixelAfterHour1 = state.wallets.PIXEL;
      expect(setMachineCoin(state, starterMachineId, 'BYTE')).toBe(false);
      expect(setMachineCoin(state, starterMachineId, 'LUMA')).toBe(true);
      tickMining(state, 1);
      expect(state.wallets.PIXEL).toBeCloseTo(pixelAfterHour1, 8);
      expect(state.wallets.LUMA).toBeGreaterThan(0);
    });

    it('supports all 7 machines, multi-algorithm compatibility, and pool fees', () => {
      expect(MACHINES.length).toBeGreaterThanOrEqual(7);
      const minihash = MACHINE_MAP.minihash_100;
      const quantum = MACHINE_MAP.quantumhash_z;

      expect(isCoinSupportedByMachine(minihash, 'PIXEL')).toBe(true);
      expect(isCoinSupportedByMachine(minihash, 'LUMA')).toBe(true);
      expect(isCoinSupportedByMachine(minihash, 'NOVA')).toBe(false);

      for (const coin of CRYPTO_IDS) {
        expect(isCoinSupportedByMachine(quantum, coin)).toBe(true);
        expect(getMachineAlgorithmHashrate(quantum, coin)).toBeGreaterThan(0);
      }

      const starterMachineId = Object.keys(state.machinesById)[0];
      expect(setMachinePoolFee(state, starterMachineId, 0.05)).toBe(true);
      expect(state.machinesById[starterMachineId].poolFeeRate).toBe(0.05);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Electricity demand, capacity, overload & breaker reset
  // -------------------------------------------------------------------------
  describe('2. Electricity demand, capacity, overload, and breaker reset', () => {
    it('aggregates demand across multiple floors and applies wiring upgrade discount', () => {
      state.cash = 20000;
      const starterWatts = MACHINE_MAP.minihash_100.powerWatts; // 450W
      expect(recalculatePowerDemand(state)).toBe(starterWatts);

      // Buy second floor and place a rack + machine + cooling unit on it
      const floorRes = buyFloor(state, 'small_floor');
      expect(floorRes.ok).toBe(true);
      const floor2Id = floorRes.floorId!;

      const rackRes = buyRack(state, 'basic_shelf');
      const machRes = buyMachine(state, 'byteminer_s1'); // 800W
      const coolRes = buyCooling(state, 'vent_fan'); // 120W
      expect(rackRes.ok && machRes.ok && coolRes.ok).toBe(true);

      expect(
        placeFromInventory(state, floor2Id, rackRes.instanceId!, 'rack', 2, 2, 0).ok,
      ).toBe(true);
      expect(
        installMachineInRack(state, floor2Id, rackRes.instanceId!, 0, machRes.instanceId!)
          .ok,
      ).toBe(true);
      expect(
        placeFromInventory(state, floor2Id, coolRes.instanceId!, 'cooling', 4, 2, 0)
          .ok,
      ).toBe(true);

      // 450 + 850 + 120 = 1420W
      expect(recalculatePowerDemand(state)).toBe(450 + 850 + 120);

      // Installing wiring upgrade on floor 2 reduces machine wattage on floor 2 by 5% (850 * 0.95 = 807.5 -> rounded 1378W)
      expect(buyRoomUpgrade(state, floor2Id, 'upgrade_wiring').ok).toBe(true);
      expect(state.electricity.currentDemandWatts).toBe(1378);
    });

    it('trips breaker on overload and resets only when load is reduced below capacity', () => {
      state.cash = 20000;
      // Starter contract is 3000W; starter machine uses 450W.
      // Buy TitanMiner 9000 (3200W) and install in starter rack slot 1 -> total 3650W > 3000W
      const machRes = buyMachine(state, 'titanminer_9000');
      expect(machRes.ok).toBe(true);

      const starterRack = state.floors[0].objects.find((o) => o.category === 'rack')!;
      expect(
        installMachineInRack(
          state,
          state.floors[0].instanceId,
          starterRack.instanceId,
          1,
          machRes.instanceId!,
        ).ok,
      ).toBe(true);

      expect(state.electricity.currentDemandWatts).toBe(450 + 3200);
      expect(state.electricity.breakerTripped).toBe(true);
      expect(state.electricity.status).toBe('OVERLOADED');

      // Cannot reset breaker while still overloaded
      const failedReset = resetBreaker(state);
      expect(failedReset.ok).toBe(false);
      expect(state.electricity.status).toBe('OVERLOADED');

      // Disable TitanMiner -> demand drops back to 450W <= 3000W, but breaker stays tripped until reset
      toggleMachine(state, machRes.instanceId!);
      expect(state.electricity.currentDemandWatts).toBe(450);
      expect(state.electricity.breakerTripped).toBe(true);
      expect(state.electricity.status).toBe('OVERLOADED');

      // Now resetBreaker succeeds and restores ONLINE
      const okReset = resetBreaker(state);
      expect(okReset.ok).toBe(true);
      expect(state.electricity.breakerTripped).toBe(false);
      expect(state.electricity.status).toBe('ONLINE');
    });

    it('allows upgrading contract to resolve overload', () => {
      state.cash = 5000;
      state.electricity.currentDemandWatts = 4500;
      // Simulate a heavy load via a real machine so recalculatePowerDemand keeps 4500W
      const mach = buyMachine(state, 'titanminer_9000'); // 3200W
      const rack = state.floors[0].objects.find((o) => o.category === 'rack')!;
      installMachineInRack(
        state,
        state.floors[0].instanceId,
        rack.instanceId,
        1,
        mach.instanceId!,
      );
      expect(state.electricity.status).toBe('OVERLOADED');

      const upg = upgradeContract(state, 'contract_residential'); // 6000W
      expect(upg.ok).toBe(true);
      expect(state.electricity.capacityWatts).toBe(
        CONTRACT_MAP.contract_residential.capacityWatts,
      );
      expect(state.electricity.breakerTripped).toBe(false);
      expect(state.electricity.status).toBe('ONLINE');
    });
  });

  // -------------------------------------------------------------------------
  // 3. Monthly bill generation, overdue disconnection & reconnection
  // -------------------------------------------------------------------------
  describe('3. Monthly bill generation, overdue disconnection, and reconnection', () => {
    it('generates a bill accurately and never duplicates bills for the same month in simulation', () => {
      state.electricity.currentMonthKwh = 100;
      const bill = generateMonthlyBill(state, 1, 1);

      const expectedFixed = CONTRACT_MAP.contract_starter.monthlyFixedFee;
      const expectedTotal = Number(
        (100 * ELECTRICITY_CONFIG.ratePerKwh + expectedFixed).toFixed(2),
      );
      expect(bill.month).toBe(1);
      expect(bill.year).toBe(1);
      expect(bill.totalAmount).toBe(expectedTotal);
      expect(state.electricity.currentMonthKwh).toBe(0);
      expect(state.bills).toHaveLength(1);

      // Advance simulation across month 1 -> month 2 boundary (set time right before midnight on Day 30)
      const fresh = createInitialGameState();
      fresh.time.day = 30;
      fresh.time.hour = 23;
      fresh.time.minute = 50;
      fresh.time.speed = 1;

      // 1 real second = 10 game minutes -> crosses into Day 1, Month 2
      stepSimulation(fresh, 1);
      expect(fresh.time.month).toBe(2);
      expect(fresh.time.day).toBe(1);
      expect(fresh.bills).toHaveLength(1);
      expect(fresh.bills[0].month).toBe(1);

      // Subsequent ticks in Month 2 must NOT generate another Month 1 bill
      stepSimulation(fresh, 5);
      expect(fresh.bills).toHaveLength(1);
    });

    it('disconnects power on overdue bill and restores power after paying bill + reconnection fee', () => {
      state.cash = 1000;
      state.electricity.currentMonthKwh = 200;
      const bill = generateMonthlyBill(state, 1, 1);

      // Advance current date past dueDate
      state.time.day = bill.dueDay + 1;
      state.time.month = bill.dueMonth;
      state.time.year = bill.dueYear;

      checkOverdueBills(state);
      expect(bill.overdue).toBe(true);
      expect(state.electricity.disconnectedForUnpaidBill).toBe(true);
      expect(state.electricity.reconnectionFeeDue).toBe(
        ELECTRICITY_CONFIG.reconnectionFee,
      );
      expect(state.electricity.status).toBe('DISCONNECTED');

      // Cannot reconnect before paying overdue bill
      const blockedReconnect = reconnectPower(state);
      expect(blockedReconnect.ok).toBe(false);

      // Pay bill
      const cashBefore = state.cash;
      const payRes = payBill(state, bill.id);
      expect(payRes.ok).toBe(true);
      expect(bill.paid).toBe(true);
      expect(bill.overdue).toBe(false);
      expect(state.cash).toBeCloseTo(cashBefore - bill.totalAmount, 2);

      // Reconnect power (deducts reconnection fee and restores ONLINE)
      const reconnectRes = reconnectPower(state);
      expect(reconnectRes.ok).toBe(true);
      expect(state.cash).toBeCloseTo(
        cashBefore - bill.totalAmount - ELECTRICITY_CONFIG.reconnectionFee,
        2,
      );
      expect(state.electricity.disconnectedForUnpaidBill).toBe(false);
      expect(state.electricity.reconnectionFeeDue).toBe(0);
      expect(state.electricity.status).toBe('ONLINE');
      evaluatePowerStatus(state);
      expect(state.electricity.status).toBe('ONLINE');
    });
  });

  // -------------------------------------------------------------------------
  // 4. Hunger, starvation, emergency recovery & food consumption
  // -------------------------------------------------------------------------
  describe('4. Hunger reduction, starvation, emergency recovery, and food consumption', () => {
    it('reduces hunger over time and pushes low hunger warning below threshold', () => {
      state.hunger = 30;
      // 10 hours * 1.25/hr = 12.5 decay -> 17.5 (< 25 threshold)
      tickHunger(state, 10);
      expect(state.hunger).toBeCloseTo(17.5, 5);
      expect(
        state.notifications.some((n) => n.title === 'Low Hunger'),
      ).toBe(true);
    });

    it('decays health when starving and triggers emergency recovery without losing save', () => {
      const recoverySpy = vi.fn();
      eventBus.on('gameover:recovery', recoverySpy);

      state.cash = 500;
      state.hunger = 0;
      state.health = 10;
      const ownedMachineCount = Object.keys(state.machinesById).length;
      const ownedFloorCount = state.floors.length;

      // 3 hours * 4.0/hr = 12 health loss -> hits 0 -> triggers emergency recovery
      tickHunger(state, 3);

      expect(state.cash).toBe(500 - SURVIVAL_CONFIG.emergencyRecoveryCost);
      expect(state.hunger).toBe(SURVIVAL_CONFIG.emergencyHungerRestore);
      expect(state.health).toBe(SURVIVAL_CONFIG.emergencyHealthRestore);
      expect(recoverySpy).toHaveBeenCalledTimes(1);

      // Save state (floors, machines) remains intact
      expect(Object.keys(state.machinesById)).toHaveLength(ownedMachineCount);
      expect(state.floors).toHaveLength(ownedFloorCount);

      // Also verify cash never goes negative on emergency recovery
      state.cash = 50;
      state.hunger = 0;
      state.health = 1;
      tickHunger(state, 1);
      expect(state.cash).toBe(0);
    });

    it('consumes food from inventory to restore hunger and health', () => {
      state.hunger = 40;
      state.health = 80;
      state.inventory.foods = { premium_meal: 1 };

      const meal = FOOD_MAP.premium_meal;
      const res = consumeFood(state, 'premium_meal');
      expect(res.ok).toBe(true);
      expect(state.inventory.foods.premium_meal).toBeUndefined();
      expect(state.hunger).toBe(Math.min(100, 40 + meal.hungerRestore));
      expect(state.health).toBe(Math.min(100, 80 + meal.healthRestore));

      // Cannot consume food not in inventory
      const emptyRes = consumeFood(state, 'premium_meal');
      expect(emptyRes.ok).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 5. Market price fluctuations, trading, transaction history & valuation
  // -------------------------------------------------------------------------
  describe('5. Market price fluctuations, trading, and business valuation', () => {
    it('fluctuates market prices within min/max bounds and records history', () => {
      const initialHistoryLen = state.market.PIXEL.history.length;
      state.time.totalMinutes = 60;
      tickMarket(state, 1, false);

      for (const coin of CRYPTO_IDS) {
        const def = CRYPTO_MAP[coin];
        const m = state.market[coin];
        expect(m.currentPrice).toBeGreaterThanOrEqual(def.minPrice);
        expect(m.currentPrice).toBeLessThanOrEqual(def.maxPrice);
        expect(m.marketCap).toBeGreaterThan(0);
        expect(m.volume24h).toBeGreaterThan(0);
      }
      expect(state.market.PIXEL.history.length).toBe(initialHistoryLen + 1);
    });

    it('validates buyCrypto and sellCrypto with slippage, PnL, and transaction history', () => {
      state.cash = 500;

      // Reject insufficient funds or invalid amounts
      expect(buyCrypto(state, 'PIXEL', 600).ok).toBe(false);
      expect(buyCrypto(state, 'PIXEL', 0).ok).toBe(false);
      expect(buyCrypto(state, 'PIXEL', -50).ok).toBe(false);
      expect(state.cash).toBe(500);

      // Valid buy with slippage & fee
      const { executionPrice } = estimateTradeImpact(state, 'PIXEL', 'BUY', 200);
      const buyRes = buyCrypto(state, 'PIXEL', 200);
      expect(buyRes.ok).toBe(true);
      expect(state.cash).toBe(300);

      const expectedFee = 200 * MARKET_CONFIG.transactionFeeRate;
      const expectedCoins = (200 - expectedFee) / executionPrice;
      expect(state.wallets.PIXEL).toBeCloseTo(expectedCoins, 6);
      expect(state.transactions).toHaveLength(1);
      expect(state.transactions[0].type).toBe('BUY');

      // Unrealized PnL tracking
      const pnlBeforeSell = getCoinPnl(state, 'PIXEL');
      expect(pnlBeforeSell.costBasisUsd).toBeCloseTo(200, 4);

      // Reject overselling coins
      expect(sellCrypto(state, 'PIXEL', expectedCoins + 1).ok).toBe(false);
      expect(sellCrypto(state, 'PIXEL', 0).ok).toBe(false);
      expect(state.wallets.PIXEL).toBeCloseTo(expectedCoins, 6);

      // Valid sell
      const sellRes = sellCrypto(state, 'PIXEL', expectedCoins);
      expect(sellRes.ok).toBe(true);
      expect(state.wallets.PIXEL).toBeCloseTo(0, 8);
      expect(state.cash).toBeGreaterThan(300);
      expect(state.transactions).toHaveLength(2);
      expect(state.transactions[0].type).toBe('SELL');
      expect(state.stats.totalTrades).toBe(2);

      const summary = getPortfolioPnlSummary(state);
      expect(typeof summary.realizedPnlUsd).toBe('number');
    });

    it('computes portfolio value and total business value accurately across 5 coins', () => {
      state.wallets.BYTE = 10;
      state.wallets.NOVA = 2;
      state.wallets.FLUX = 5;
      state.wallets.LUMA = 20;
      const expectedPortfolio =
        10 * state.market.BYTE.currentPrice +
        2 * state.market.NOVA.currentPrice +
        5 * state.market.FLUX.currentPrice +
        20 * state.market.LUMA.currentPrice;

      expect(getPortfolioValue(state)).toBeCloseTo(expectedPortfolio, 6);
      expect(getTotalBusinessValue(state)).toBeGreaterThan(
        state.cash + expectedPortfolio,
      );
    });
  });

  // -------------------------------------------------------------------------
  // 6. Inventory updates
  // -------------------------------------------------------------------------
  describe('6. Inventory updates on shop purchases', () => {
    it('adds racks, machines, cooling, decorations, and food to inventory and rejects when broke', () => {
      state.cash = 5000;

      const rack = buyRack(state, 'basic_shelf');
      expect(rack.ok).toBe(true);
      expect(state.inventory.racks).toHaveLength(1);

      const mach = buyMachine(state, 'minihash_100');
      expect(mach.ok).toBe(true);
      expect(state.inventory.machines).toHaveLength(1);
      expect(state.machinesById[mach.instanceId!]).toBeDefined();

      const cool = buyCooling(state, 'vent_fan');
      expect(cool.ok).toBe(true);
      expect(state.inventory.cooling).toHaveLength(1);

      const deco = buyDecoration(state, 'rgb_lamp');
      expect(deco.ok).toBe(true);
      expect(state.inventory.decorations).toHaveLength(1);

      const food = buyFood(state, 'sandwich', 3);
      expect(food.ok).toBe(true);
      expect(state.inventory.foods.sandwich).toBe(3);

      // Insufficient cash check
      state.cash = 1;
      expect(buyRack(state, 'basic_shelf').ok).toBe(false);
      expect(buyMachine(state, 'minihash_100').ok).toBe(false);
      expect(buyCooling(state, 'vent_fan').ok).toBe(false);
      expect(buyDecoration(state, 'rgb_lamp').ok).toBe(false);
      expect(buyFood(state, 'sandwich', 1).ok).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 7. Grid placement validation & rack capacity
  // -------------------------------------------------------------------------
  describe('7. Grid placement validation and rack capacity limits', () => {
    it('enforces room boundaries, door/panel collision, object overlap, rotation, and moving', () => {
      const floor = state.floors[0]; // 12x8, door=(0,4), panel=(0,1)
      // standard_rack is 2x1 at rotation 0, 1x2 at rotation 90
      expect(getObjectFootprint('standard_rack', 'rack', 0)).toEqual({
        width: 2,
        height: 1,
      });
      expect(getObjectFootprint('standard_rack', 'rack', 90)).toEqual({
        width: 1,
        height: 2,
      });

      // Out of bounds
      expect(canPlaceObject(floor, 'standard_rack', 'rack', -1, 0, 0)).toBe(false);
      expect(canPlaceObject(floor, 'standard_rack', 'rack', 11, 0, 0)).toBe(false); // 11+2=13 > 12
      expect(canPlaceObject(floor, 'standard_rack', 'rack', 5, 7, 90)).toBe(false); // 7+2=9 > 8

      // Door & panel collision
      expect(canPlaceObject(floor, 'basic_shelf', 'rack', floor.doorX, floor.doorY, 0)).toBe(false);
      expect(canPlaceObject(floor, 'basic_shelf', 'rack', floor.panelX, floor.panelY, 0)).toBe(false);

      // Overlap with starter rack at (2,1)
      expect(canPlaceObject(floor, 'basic_shelf', 'rack', 2, 1, 0)).toBe(false);

      // Valid placement from inventory & movePlacedObject
      state.cash = 2000;
      const rackRes = buyRack(state, 'standard_rack');
      expect(rackRes.ok).toBe(true);

      const placeRes = placeFromInventory(
        state,
        floor.instanceId,
        rackRes.instanceId!,
        'rack',
        5,
        2,
        0,
      );
      expect(placeRes.ok).toBe(true);
      expect(state.inventory.racks).toHaveLength(0);

      // Cannot move onto starter rack (2,1), can move onto adjacent cell overlapping own old footprint (6,2)
      expect(movePlacedObject(state, floor.instanceId, rackRes.instanceId!, 2, 1, 0).ok).toBe(false);
      expect(movePlacedObject(state, floor.instanceId, rackRes.instanceId!, 6, 2, 90).ok).toBe(true);
    });

    it('enforces rack capacity limits when installing machines', () => {
      state.cash = 5000;
      const floor = state.floors[0];
      const rackRes = buyRack(state, 'basic_shelf'); // capacity = 2
      const m1 = buyMachine(state, 'minihash_100');
      const m2 = buyMachine(state, 'minihash_100');
      const m3 = buyMachine(state, 'minihash_100');

      placeFromInventory(state, floor.instanceId, rackRes.instanceId!, 'rack', 4, 2, 0);

      expect(
        installMachineInRack(state, floor.instanceId, rackRes.instanceId!, 0, m1.instanceId!)
          .ok,
      ).toBe(true);
      expect(
        installMachineInRack(state, floor.instanceId, rackRes.instanceId!, 1, m2.instanceId!)
          .ok,
      ).toBe(true);

      // Cannot install into already occupied slot or beyond capacity
      expect(
        installMachineInRack(state, floor.instanceId, rackRes.instanceId!, 1, m3.instanceId!)
          .ok,
      ).toBe(false);
      expect(
        installMachineInRack(state, floor.instanceId, rackRes.instanceId!, 2, m3.instanceId!)
          .ok,
      ).toBe(false);
      expect(RACK_MAP.basic_shelf.capacity).toBe(2);
      expect(state.inventory.machines).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Floor expansion
  // -------------------------------------------------------------------------
  describe('8. Floor expansion', () => {
    it('buys a new floor, switches floors, and aggregates demand across floors', () => {
      const floor1Id = state.floors[0].instanceId;
      state.cash = 10000;

      const buyRes = buyFloor(state, 'small_floor');
      expect(buyRes.ok).toBe(true);
      const floor2Id = buyRes.floorId!;

      expect(state.floors).toHaveLength(2);
      expect(state.activeFloorId).toBe(floor2Id);
      expect(state.cash).toBe(10000 - FLOOR_MAP.small_floor.price);

      // Switch back to floor 1 and reject unknown floor IDs
      expect(switchFloor(state, floor1Id)).toBe(true);
      expect(state.activeFloorId).toBe(floor1Id);
      expect(switchFloor(state, 'nonexistent_floor')).toBe(false);

      // Add a machine on floor 2 and verify aggregated demand across both floors
      const rack = buyRack(state, 'basic_shelf');
      const mach = buyMachine(state, 'minihash_100');
      placeFromInventory(state, floor2Id, rack.instanceId!, 'rack', 2, 2, 0);
      installMachineInRack(state, floor2Id, rack.instanceId!, 0, mach.instanceId!);

      expect(state.electricity.currentDemandWatts).toBe(
        MACHINE_MAP.minihash_100.powerWatts * 2,
      );
    });
  });

  // -------------------------------------------------------------------------
  // 9. Save & load serialization
  // -------------------------------------------------------------------------
  describe('9. Save & load serialization', () => {
    it('round-trips GameState via exportSaveJson and importSaveJson', () => {
      state.cash = 4321.5;
      state.wallets.NOVA = 3.25;
      state.hunger = 64;
      state.health = 88;
      buyFloor(state, 'small_floor'); // won't succeed if cash < 2500, here cash is 4321.5

      const json = exportSaveJson(state);
      const loaded = importSaveJson(json);

      expect(loaded).not.toBeNull();
      expect(loaded!.cash).toBe(state.cash);
      expect(loaded!.wallets.NOVA).toBe(3.25);
      expect(loaded!.hunger).toBe(64);
      expect(loaded!.health).toBe(88);
      expect(loaded!.floors).toHaveLength(2);
      expect(loaded!.activeFloorId).toBe(state.activeFloorId);
    });

    it('rejects corrupted JSON and malformed state safely', () => {
      expect(importSaveJson('{broken json')).toBeNull();
      expect(importSaveJson('null')).toBeNull();
      expect(importSaveJson('[]')).toBeNull();
      expect(validateAndMigrateState({ version: 1 })).toBeNull();

      // Missing coin entry or empty floors should be rejected
      const badFloors = structuredClone(state) as unknown as Record<string, unknown>;
      badFloors.floors = [];
      expect(validateAndMigrateState(badFloors)).toBeNull();

      const badCash = structuredClone(state) as unknown as Record<string, unknown>;
      badCash.cash = Number.NaN;
      expect(validateAndMigrateState(badCash)).toBeNull();

      // Clamps out-of-range hunger/health and repairs invalid activeFloorId
      const fixable = structuredClone(state);
      fixable.hunger = 150;
      fixable.health = -20;
      fixable.activeFloorId = 'deleted_floor';
      const migrated = validateAndMigrateState(fixable);
      expect(migrated).not.toBeNull();
      expect(migrated!.hunger).toBe(100);
      expect(migrated!.health).toBe(0);
      expect(migrated!.activeFloorId).toBe(fixable.floors[0].instanceId);
    });
  });
});
