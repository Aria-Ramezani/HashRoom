import { MINING_CONFIG } from '../data/balance';
import { CRYPTO_IDS, CRYPTO_MAP } from '../data/cryptocurrencies';
import { MACHINE_MAP } from '../data/machines';
import { eventBus } from '../game/EventBus';
import type { CryptoId, GameState, MachineDefinition } from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';
import { pushNotification } from './NotificationSystem';
import { getAllOwnedFloors } from './PropertySystem';
import { recordExpense } from './StatsHelper';

/**
 * Toggles all owned machines ON or OFF at once.
 */
export function setAllMachinesEnabled(
  state: GameState,
  enabled: boolean,
): { changed: number; total: number } {
  const machines = Object.values(state.machinesById);
  let changed = 0;
  for (const machine of machines) {
    if (enabled) {
      if (machine.durability > 0 && !machine.enabled) {
        machine.enabled = true;
        changed += 1;
      }
    } else if (machine.enabled) {
      machine.enabled = false;
      machine.overheated = false;
      changed += 1;
    }
  }
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'click' });
  return { changed, total: machines.length };
}
import {
  getTemperatureEfficiencyMultiplier,
  getTemperatureWearMultiplier,
} from './TemperatureSystem';

export interface MiningSummary {
  totalHashrate: number;
  activeMachines: number;
  disabledMachines: number;
  productionPerHour: Record<CryptoId, number>;
  estimatedDailyRevenueUsd: number;
  hashrateByCoin: Record<CryptoId, number>;
  averagePoolFeeRate: number;
}

/**
 * Returns true if the given machine definition supports the target coin's mining algorithm.
 */
export function isCoinSupportedByMachine(
  def: MachineDefinition,
  coin: CryptoId,
): boolean {
  const cryptoDef = CRYPTO_MAP[coin];
  if (!cryptoDef) return false;
  return def.supportedAlgorithms.includes(cryptoDef.algorithm);
}

/**
 * Returns the machine's base hashrate for a given coin's algorithm (0 if unsupported).
 */
export function getMachineAlgorithmHashrate(
  def: MachineDefinition,
  coin: CryptoId,
): number {
  const cryptoDef = CRYPTO_MAP[coin];
  if (!cryptoDef) return 0;
  if (!def.supportedAlgorithms.includes(cryptoDef.algorithm)) {
    return 0;
  }
  return def.hashrateByAlgorithm[cryptoDef.algorithm] ?? def.hashrate;
}

/**
 * Computes effective thermal multiplier considering both floor ambient curve
 * and the machine's specific tempLimit / criticalTempLimit.
 */
function getMachineThermalMultiplier(
  floorTemp: number,
  def: MachineDefinition,
): { effMultiplier: number; throttled: boolean; critical: boolean } {
  const baseTempEff = getTemperatureEfficiencyMultiplier(floorTemp);
  if (floorTemp >= def.criticalTempLimit) {
    return { effMultiplier: 0, throttled: true, critical: true };
  }
  if (floorTemp >= def.tempLimit) {
    return { effMultiplier: baseTempEff * 0.7, throttled: true, critical: false };
  }
  return { effMultiplier: baseTempEff, throttled: false, critical: false };
}

/**
 * Computes current mining summary across all floors and placed racks.
 */
export function getMiningSummary(state: GameState): MiningSummary {
  const productionPerHour: Record<CryptoId, number> = {
    PIXEL: 0,
    BYTE: 0,
    NOVA: 0,
    FLUX: 0,
    LUMA: 0,
  };
  const hashrateByCoin: Record<CryptoId, number> = {
    PIXEL: 0,
    BYTE: 0,
    NOVA: 0,
    FLUX: 0,
    LUMA: 0,
  };
  let totalHashrate = 0;
  let activeMachines = 0;
  let disabledMachines = 0;
  let poolFeeSum = 0;

  const powerOnline = state.electricity.status === 'ONLINE';

  for (const floor of getAllOwnedFloors(state)) {
    for (const obj of floor.objects) {
      if (obj.category !== 'rack' || !obj.slots) continue;

      for (const machineId of obj.slots) {
        if (!machineId) continue;
        const machine = state.machinesById[machineId];
        if (!machine) continue;

        if (!machine.enabled || machine.durability <= 0) {
          disabledMachines += 1;
          continue;
        }

        activeMachines += 1;
        const poolFeeRate = Math.min(
          0.25,
          Math.max(0, machine.poolFeeRate ?? MINING_CONFIG.defaultPoolFeeRate),
        );
        poolFeeSum += poolFeeRate;

        if (!powerOnline) continue;

        const def = MACHINE_MAP[machine.definitionId];
        if (!def) continue;

        const coin = machine.targetCoin;
        const algoHashrate = getMachineAlgorithmHashrate(def, coin);
        if (algoHashrate <= 0) continue;

        const thermal = getMachineThermalMultiplier(floor.temperature, def);
        if (thermal.critical) continue;

        const effectiveHashrate =
          algoHashrate *
          def.efficiency *
          thermal.effMultiplier *
          (0.4 + 0.6 * (machine.durability / 100));

        totalHashrate += effectiveHashrate;
        hashrateByCoin[coin] += effectiveHashrate;

        const cryptoDef = CRYPTO_MAP[coin];
        const marketState = state.market[coin];
        const grossCoinsPerHour =
          (effectiveHashrate * cryptoDef.baseBlockReward) /
          (cryptoDef.difficulty * marketState.difficultyMultiplier);
        const netCoinsPerHour = grossCoinsPerHour * (1 - poolFeeRate);

        productionPerHour[coin] += netCoinsPerHour;
      }
    }
  }

  let estimatedDailyRevenueUsd = 0;
  for (const coin of CRYPTO_IDS) {
    estimatedDailyRevenueUsd +=
      productionPerHour[coin] * state.market[coin].currentPrice * 24;
  }

  return {
    totalHashrate,
    activeMachines,
    disabledMachines,
    productionPerHour,
    estimatedDailyRevenueUsd,
    hashrateByCoin,
    averagePoolFeeRate: activeMachines > 0 ? poolFeeSum / activeMachines : MINING_CONFIG.defaultPoolFeeRate,
  };
}

/**
 * Advances mining production and machine durability wear for elapsed hours.
 */
export function tickMining(state: GameState, hoursElapsed: number): void {
  if (hoursElapsed <= 0 || state.electricity.status !== 'ONLINE') {
    return;
  }

  let powerChanged = false;

  for (const floor of getAllOwnedFloors(state)) {
    const tempWear = getTemperatureWearMultiplier(floor.temperature);

    for (const obj of floor.objects) {
      if (obj.category !== 'rack' || !obj.slots) continue;

      for (const machineId of obj.slots) {
        if (!machineId) continue;
        const machine = state.machinesById[machineId];
        if (!machine || !machine.enabled || machine.durability <= 0) continue;

        const def = MACHINE_MAP[machine.definitionId];
        if (!def) continue;

        const thermal = getMachineThermalMultiplier(floor.temperature, def);
        machine.overheated = thermal.throttled;

        if (thermal.critical) {
          machine.enabled = false;
          powerChanged = true;
          pushNotification(
            state,
            'Thermal Shutdown!',
            `${def.name} exceeded its ${def.criticalTempLimit}°C limit on ${floor.name} and shut down! Add cooling before restarting.`,
            'danger',
            {
              titleKey: 'notif.thermalShutdownTitle',
              messageKey: 'notif.thermalShutdownMsg',
              messageVars: {
                name: def.name,
                temp: def.criticalTempLimit,
                floor: floor.name,
              },
            },
          );
          continue;
        }

        const coin = machine.targetCoin;
        const algoHashrate = getMachineAlgorithmHashrate(def, coin);
        if (algoHashrate <= 0) continue;

        const cryptoDef = CRYPTO_MAP[coin];
        const marketState = state.market[coin];
        const poolFeeRate = Math.min(
          0.25,
          Math.max(0, machine.poolFeeRate ?? MINING_CONFIG.defaultPoolFeeRate),
        );

        const effectiveHashrate =
          algoHashrate *
          def.efficiency *
          thermal.effMultiplier *
          (0.4 + 0.6 * (machine.durability / 100));

        const grossCoins =
          (effectiveHashrate * cryptoDef.baseBlockReward * hoursElapsed) /
          (cryptoDef.difficulty * marketState.difficultyMultiplier);
        const netCoins = Math.max(0, grossCoins * (1 - poolFeeRate));

        state.wallets[coin] += netCoins;
        machine.totalMined += netCoins;
        machine.operatingHours = (machine.operatingHours ?? 0) + hoursElapsed;
        state.stats.totalCoinsMined[coin] += netCoins;

        // Track newly mined supply in market state (capped by maxSupply)
        marketState.circulatingSupply = Math.min(
          cryptoDef.maxSupply,
          marketState.circulatingSupply + netCoins,
        );

        const wearMult = thermal.throttled ? tempWear * 1.35 : tempWear;
        const durabilityLoss =
          MINING_CONFIG.durabilityLossPerHour *
          wearMult *
          (1.2 - def.reliability) *
          hoursElapsed;
        machine.durability = Math.max(0, machine.durability - durabilityLoss);

        if (machine.durability === 0) {
          machine.enabled = false;
          powerChanged = true;
          pushNotification(
            state,
            'Machine Broken',
            `${def.name} reached 0% durability and shut down. Repair it to resume mining.`,
            'warning',
          );
        }
      }
    }
  }

  if (powerChanged) {
    recalculatePowerDemand(state);
    evaluatePowerStatus(state);
  }
}

/**
 * Toggles a machine's enabled state and recalculates power demand.
 */
export function toggleMachine(state: GameState, machineId: string): boolean {
  const machine = state.machinesById[machineId];
  if (!machine) return false;
  if (!machine.enabled && machine.durability <= 0) return false;

  machine.enabled = !machine.enabled;
  if (!machine.enabled) {
    machine.overheated = false;
  }
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'click' });
  return true;
}

/**
 * Sets the target cryptocurrency for a machine if its algorithm is compatible.
 */
export function setMachineCoin(
  state: GameState,
  machineId: string,
  coin: CryptoId,
): boolean {
  const machine = state.machinesById[machineId];
  if (!machine) return false;

  const def = MACHINE_MAP[machine.definitionId];
  if (def && !isCoinSupportedByMachine(def, coin)) {
    return false;
  }

  machine.targetCoin = coin;
  eventBus.emit('sound:play', { key: 'click' });
  return true;
}

/**
 * Sets a machine's mining pool fee rate (0 to 0.10).
 */
export function setMachinePoolFee(
  state: GameState,
  machineId: string,
  poolFeeRate: number,
): boolean {
  const machine = state.machinesById[machineId];
  if (!machine || !Number.isFinite(poolFeeRate)) return false;
  machine.poolFeeRate = Math.min(0.1, Math.max(0, poolFeeRate));
  eventBus.emit('sound:play', { key: 'click' });
  return true;
}

/**
 * Repairs a machine to max durability for a cash cost proportional to missing durability.
 */
export function repairMachine(
  state: GameState,
  machineId: string,
): { ok: boolean; cost?: number; error?: string } {
  const machine = state.machinesById[machineId];
  if (!machine) {
    return { ok: false, error: 'Machine not found.' };
  }

  const def = MACHINE_MAP[machine.definitionId];
  const maxDurability = def ? def.maxDurability : 100;
  const missing = Math.max(0, maxDurability - machine.durability);
  if (missing <= 0.01) {
    return { ok: false, error: 'Machine is already at full durability.' };
  }

  const cost = Math.max(1, Math.ceil(missing * MINING_CONFIG.repairCostPerPoint));
  if (state.cash < cost) {
    return { ok: false, error: `Insufficient cash (need $${cost}).` };
  }

  state.cash -= cost;
  machine.durability = maxDurability;
  machine.repairsCount = (machine.repairsCount ?? 0) + 1;
  state.stats.totalRepairsCompleted = (state.stats.totalRepairsCompleted ?? 0) + 1;
  recordExpense(state, 'repairs', cost);
  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, cost };
}
