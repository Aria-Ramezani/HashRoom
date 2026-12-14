import { ELECTRICITY_CONFIG, TIME_CONFIG } from '../data/balance';
import { COOLING_MAP } from '../data/cooling';
import { CONTRACT_MAP, ROOM_UPGRADE_MAP } from '../data/floors';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { PROPERTY_MAP } from '../data/properties';
import { eventBus } from '../game/EventBus';
import type { GameState, YardPlacedObject } from '../types/game';
import { pushNotification } from './NotificationSystem';
import { getAllOwnedFloors } from './PropertySystem';
import { recordExpense } from './StatsHelper';

/**
 * Returns deterministic simulated wind strength multiplier (0.65 .. 1.0) for a given game time.
 * Smoothed so wind dips gently without triggering abrupt constant breaker trips.
 */
export function getSimulatedWindFactor(totalMinutes: number): number {
  const hours = totalMinutes / 60;
  const wave = 0.825 + 0.115 * Math.sin(hours * 0.12) + 0.06 * Math.cos(hours * 0.06);
  return Math.max(0.65, Math.min(1.0, wave));
}

/**
 * Returns solar irradiance multiplier (0 .. 1) based on time of day (6:00 to 19:00).
 * Uses a slightly flattened daytime curve to keep afternoon/morning solar gentler.
 */
export function getSolarIrradianceFactor(hour: number, minute: number): number {
  const h = hour + minute / 60;
  if (h <= ELECTRICITY_CONFIG.solarPeakStartHour || h >= ELECTRICITY_CONFIG.solarPeakEndHour) {
    return 0;
  }
  const span = ELECTRICITY_CONFIG.solarPeakEndHour - ELECTRICITY_CONFIG.solarPeakStartHour;
  const phase = (h - ELECTRICITY_CONFIG.solarPeakStartHour) / span;
  return Math.max(0, Math.pow(Math.sin(phase * Math.PI), 0.65));
}

function getAllOwnedYardObjects(state: GameState): YardPlacedObject[] {
  if (!state.properties || state.properties.length === 0) return [];
  const all: YardPlacedObject[] = [];
  for (const prop of state.properties) {
    if (prop.yard?.objects) {
      all.push(...prop.yard.objects);
    }
  }
  return all;
}

function getTotalUtilityWatts(state: GameState): number {
  if (state.properties && state.properties.length > 0) {
    let sum = 0;
    for (const prop of state.properties) {
      const propDef = PROPERTY_MAP[prop.definitionId];
      sum += prop.utilityCapacityWatts || propDef?.baseUtilityWatts || ELECTRICITY_CONFIG.baseUtilityCapacityWatts;
    }
    return sum;
  }
  return state.electricity.utilityCapacityWatts ?? ELECTRICITY_CONFIG.baseUtilityCapacityWatts;
}

export interface PowerDistributionSnapshot {
  utilityCapacityWatts: number;
  solarWatts: number;
  windWatts: number;
  dieselWatts: number;
  yardGenerationWatts: number;
  batteryStoredKwh: number;
  batteryCapacityKwh: number;
  batteryMaxDischargeWatts: number;
  batteryMaxChargeWatts: number;
  totalAvailableWatts: number;
}

/**
 * Computes instantaneous generation & storage capacity from the active property's yard.
 */
export function computePowerDistribution(state: GameState): PowerDistributionSnapshot {
  const utilityCapacityWatts = state.electricity.disconnectedForUnpaidBill
    ? 0
    : getTotalUtilityWatts(state);

  const yardObjects = getAllOwnedYardObjects(state);
  const solarFactor = getSolarIrradianceFactor(state.time.hour, state.time.minute);
  const windFactor = getSimulatedWindFactor(state.time.totalMinutes);

  let solarWatts = 0;
  let windWatts = 0;
  let dieselWatts = 0;
  let batteryStoredKwh = 0;
  let batteryCapacityKwh = 0;
  let batteryMaxDischargeWatts = 0;
  let batteryMaxChargeWatts = 0;

  for (const obj of yardObjects) {
    if (obj.category !== 'yard_power' || !obj.enabled) continue;
    const def = POWER_EQUIPMENT_MAP[obj.definitionId];
    if (!def) continue;
    const condFactor = Math.max(0.2, Math.min(1, obj.condition / 100));
    if (obj.condition <= 0) continue;

    if (def.type === 'solar') {
      solarWatts += def.outputWatts * solarFactor * condFactor;
    } else if (def.type === 'wind') {
      windWatts += def.outputWatts * windFactor * condFactor;
    } else if (def.type === 'diesel' || def.type === 'advanced_gen') {
      dieselWatts += def.outputWatts * condFactor;
    } else if (def.type === 'battery') {
      const capKwh = (def.storageKwh ?? 0) * condFactor;
      const stored = Math.max(0, Math.min(capKwh, obj.storedKwh ?? 0));
      batteryCapacityKwh += capKwh;
      batteryStoredKwh += stored;
      batteryMaxChargeWatts += def.maxChargeWatts ?? 0;
      if (stored > 0.001) {
        batteryMaxDischargeWatts += def.maxDischargeWatts ?? 0;
      }
    }
  }

  const yardGenerationWatts = Math.round(solarWatts + windWatts + dieselWatts);
  const totalAvailableWatts = Math.round(
    utilityCapacityWatts + yardGenerationWatts + batteryMaxDischargeWatts,
  );

  return {
    utilityCapacityWatts: Math.round(utilityCapacityWatts),
    solarWatts: Math.round(solarWatts),
    windWatts: Math.round(windWatts),
    dieselWatts: Math.round(dieselWatts),
    yardGenerationWatts,
    batteryStoredKwh: Number(batteryStoredKwh.toFixed(3)),
    batteryCapacityKwh: Number(batteryCapacityKwh.toFixed(3)),
    batteryMaxDischargeWatts: Math.round(batteryMaxDischargeWatts),
    batteryMaxChargeWatts: Math.round(batteryMaxChargeWatts),
    totalAvailableWatts,
  };
}

/**
 * Sums powerWatts of all enabled machines inside placed racks across all floors
 * (accounting for upgrade_wiring efficiency bonus per floor) plus all enabled
 * cooling units across all floors. Updates state.electricity.currentDemandWatts.
 */
export function recalculatePowerDemand(state: GameState): number {
  let totalWatts = 0;

  for (const floor of getAllOwnedFloors(state)) {
    let wiringBonus = 0;
    for (const upgradeId of floor.upgrades) {
      const upgrade = ROOM_UPGRADE_MAP[upgradeId];
      if (upgrade?.effectType === 'wiring') {
        wiringBonus += upgrade.effectValue;
      }
    }
    const floorPowerMultiplier = Math.max(0.5, 1 - wiringBonus);

    for (const obj of floor.objects) {
      if (obj.category === 'rack' && obj.slots) {
        for (const machineId of obj.slots) {
          if (!machineId) continue;
          const machine = state.machinesById[machineId];
          if (!machine || !machine.enabled || machine.durability <= 0) continue;
          const def = MACHINE_MAP[machine.definitionId];
          if (def) {
            totalWatts += def.powerWatts * floorPowerMultiplier;
          }
        }
      } else if (obj.category === 'cooling' && obj.enabled !== false) {
        const def = COOLING_MAP[obj.definitionId];
        if (def) {
          totalWatts += def.powerWatts;
        }
      }
    }
  }

  state.electricity.currentDemandWatts = Math.round(totalWatts);
  return state.electricity.currentDemandWatts;
}

/**
 * Evaluates current power status based on unpaid-bill disconnection,
 * yard generation + battery storage + utility capacity, and breaker state.
 */
export function evaluatePowerStatus(state: GameState): void {
  const dist = computePowerDistribution(state);
  state.electricity.utilityCapacityWatts = dist.utilityCapacityWatts;
  state.electricity.solarWatts = dist.solarWatts;
  state.electricity.windWatts = dist.windWatts;
  state.electricity.dieselWatts = dist.dieselWatts;
  state.electricity.yardGenerationWatts = dist.yardGenerationWatts;
  state.electricity.batteryStoredKwh = dist.batteryStoredKwh;
  state.electricity.batteryCapacityKwh = dist.batteryCapacityKwh;
  state.electricity.capacityWatts = Math.max(
    state.electricity.disconnectedForUnpaidBill ? 0 : dist.totalAvailableWatts,
    0,
  );

  if (state.electricity.disconnectedForUnpaidBill && dist.yardGenerationWatts + dist.batteryMaxDischargeWatts <= 0) {
    state.electricity.status = 'DISCONNECTED';
    state.electricity.gridImportWatts = 0;
    return;
  }

  if (state.electricity.currentDemandWatts > dist.totalAvailableWatts) {
    const wasTripped = state.electricity.breakerTripped;
    state.electricity.breakerTripped = true;
    state.electricity.loadSheddingActive = true;
    state.electricity.status = state.electricity.disconnectedForUnpaidBill ? 'DISCONNECTED' : 'OVERLOADED';

    if (!wasTripped) {
      pushNotification(
        state,
        'Power Shortage / Breaker Tripped!',
        'Demand exceeds your utility hookup + yard generation + battery discharge. Add generators in the Yard or disable equipment, then reset the breaker.',
        'danger',
        {
          titleKey: 'notif.powerTrippedTitle',
          messageKey: 'notif.powerTrippedMsg',
        },
      );
    }
    return;
  }

  if (state.electricity.breakerTripped) {
    state.electricity.status = 'OVERLOADED';
    return;
  }

  state.electricity.loadSheddingActive = false;
  state.electricity.status = 'ONLINE';
}

/**
 * Returns true when power supply has recovered above demand with enough headroom
 * to safely reset a tripped breaker without immediately re-tripping.
 */
export function isPowerStableForBreakerReset(state: GameState): boolean {
  if (state.electricity.disconnectedForUnpaidBill) {
    return false;
  }
  recalculatePowerDemand(state);
  const dist = computePowerDistribution(state);
  const demand = state.electricity.currentDemandWatts;
  if (demand > dist.totalAvailableWatts) {
    return false;
  }
  // If stable capacity (utility + fuel gens + battery) already covers demand, it is unconditionally stable.
  const stableCapacity =
    dist.utilityCapacityWatts + dist.dieselWatts + dist.batteryMaxDischargeWatts;
  if (demand <= stableCapacity) {
    return true;
  }
  // When relying on solar/wind output, require a small 3% stability margin so edge jitter won't immediately re-trip.
  return dist.totalAvailableWatts >= Math.ceil(demand * 1.03);
}

/**
 * Resets a tripped circuit breaker if demand no longer exceeds available capacity.
 */
export function resetBreaker(state: GameState): { ok: boolean; error?: string } {
  if (state.electricity.disconnectedForUnpaidBill) {
    return { ok: false, error: 'Power is disconnected due to unpaid bills.' };
  }

  recalculatePowerDemand(state);
  const dist = computePowerDistribution(state);
  if (state.electricity.currentDemandWatts > dist.totalAvailableWatts) {
    return {
      ok: false,
      error: 'Demand still exceeds total available capacity. Turn off equipment or install yard power generation.',
    };
  }

  state.electricity.breakerTripped = false;
  state.electricity.loadSheddingActive = false;
  state.electricity.status = 'ONLINE';
  eventBus.emit('sound:play', { key: 'click' });
  return { ok: true };
}

/**
 * Legacy helper retained for backward compatibility with existing tests/saves;
 * UI no longer exposes arbitrary contract capacity upgrades.
 */
export function upgradeContract(
  state: GameState,
  contractId: string,
): { ok: boolean; error?: string } {
  const contract = CONTRACT_MAP[contractId];
  if (!contract) {
    return { ok: false, error: 'Invalid electricity contract.' };
  }
  if (state.electricity.contractId === contractId) {
    return { ok: false, error: 'You are already on this electricity contract.' };
  }
  if (state.cash < contract.price) {
    return { ok: false, error: 'Insufficient cash for this contract upgrade.' };
  }

  state.cash = Math.max(0, state.cash - contract.price);
  state.electricity.contractId = contract.id;
  state.electricity.utilityCapacityWatts = contract.capacityWatts;
  const activeProp =
    state.properties?.find((p) => p.instanceId === state.activePropertyId) ??
    state.properties?.[0];
  if (activeProp) {
    activeProp.utilityCapacityWatts = contract.capacityWatts;
  }

  if (
    state.electricity.breakerTripped &&
    state.electricity.currentDemandWatts <= contract.capacityWatts
  ) {
    state.electricity.breakerTripped = false;
  }

  evaluatePowerStatus(state);
  return { ok: true };
}

/**
 * Returns estimated daily grid electricity usage cost in USD at current net grid import.
 */
export function getEstimatedDailyCost(state: GameState): number {
  if (state.electricity.status !== 'ONLINE') {
    return 0;
  }
  const importWatts = state.electricity.gridImportWatts ?? state.electricity.currentDemandWatts;
  return (importWatts / 1000) * 24 * ELECTRICITY_CONFIG.ratePerKwh;
}

/**
 * Returns estimated monthly grid electricity bill in USD (projected 30-day grid import + fixed connection fee).
 */
export function getEstimatedMonthlyBill(state: GameState): number {
  return (
    getEstimatedDailyCost(state) * TIME_CONFIG.daysPerMonth +
    ELECTRICITY_CONFIG.baseMonthlyUtilityFee
  );
}

/**
 * Advances power generation, battery charging/discharging, fuel consumption,
 * equipment wear, and net grid import energy for the elapsed hours.
 */
export function tickElectricity(state: GameState, hoursElapsed: number): void {
  if (!Number.isFinite(hoursElapsed) || hoursElapsed <= 0) return;

  recalculatePowerDemand(state);
  let dist = computePowerDistribution(state);
  const yardObjects = getAllOwnedYardObjects(state);

  // Auto-dispatch offline fueled generators when demand exceeds current capacity
  if (
    state.electricity.autoDispatchGenerators &&
    !state.electricity.disconnectedForUnpaidBill &&
    state.electricity.currentDemandWatts > dist.totalAvailableWatts &&
    state.cash > 0
  ) {
    let deficit = state.electricity.currentDemandWatts - dist.totalAvailableWatts;
    let startedAny = false;
    for (const obj of yardObjects) {
      if (deficit <= 0) break;
      if (obj.category !== 'yard_power' || obj.enabled || obj.condition <= 0) continue;
      const def = POWER_EQUIPMENT_MAP[obj.definitionId];
      if (!def || (def.type !== 'diesel' && def.type !== 'advanced_gen')) continue;
      obj.enabled = true;
      startedAny = true;
      deficit -= def.outputWatts * Math.max(0.2, Math.min(1, obj.condition / 100));
    }
    if (startedAny) {
      dist = computePowerDistribution(state);
      if (state.electricity.currentDemandWatts <= dist.totalAvailableWatts) {
        state.electricity.breakerTripped = false;
        state.electricity.loadSheddingActive = false;
      }
    }
  }

  evaluatePowerStatus(state);

  const batteries = yardObjects.filter(
    (o) => o.category === 'yard_power' && o.enabled && POWER_EQUIPMENT_MAP[o.definitionId]?.type === 'battery',
  );

  // Wear & fuel/maintenance for active yard generation
  for (const obj of yardObjects) {
    if (obj.category !== 'yard_power' || !obj.enabled || obj.condition <= 0) continue;
    const def = POWER_EQUIPMENT_MAP[obj.definitionId];
    if (!def) continue;

    obj.operatingHours += hoursElapsed;

    if (def.type === 'diesel' || def.type === 'advanced_gen') {
      const demandRatio =
        state.electricity.status === 'ONLINE'
          ? Math.max(0.2, Math.min(1, state.electricity.currentDemandWatts / Math.max(1, dist.yardGenerationWatts)))
          : 0.1;
      const fuelCost = (def.fuelCostPerHour ?? 0) * demandRatio * hoursElapsed;
      const maintCost = (def.maintenancePerHour ?? 0) * hoursElapsed;
      const totalGenCost = fuelCost + maintCost;
      if (state.cash >= totalGenCost) {
        state.cash = Math.max(0, Number((state.cash - totalGenCost).toFixed(8)));
        state.electricity.currentMonthFuelCost += fuelCost;
        state.electricity.currentMonthMaintenanceCost += maintCost;
        state.electricity.totalFuelSpent += fuelCost;
        recordExpense(state, 'electricity', totalGenCost);
      } else {
        // Out of cash for fuel -> shut down fuel generator
        obj.enabled = false;
      }
      obj.condition = Math.max(0, obj.condition - ELECTRICITY_CONFIG.generatorWearPerHour * hoursElapsed);
    } else if (def.type === 'solar' || def.type === 'wind') {
      const maintCost = (def.maintenancePerHour ?? 0) * hoursElapsed;
      if (state.cash >= maintCost) {
        state.cash = Math.max(0, Number((state.cash - maintCost).toFixed(8)));
        state.electricity.currentMonthMaintenanceCost += maintCost;
        recordExpense(state, 'electricity', maintCost);
      }
      obj.condition = Math.max(0, obj.condition - ELECTRICITY_CONFIG.generatorWearPerHour * 0.4 * hoursElapsed);
    } else if (def.type === 'battery') {
      obj.condition = Math.max(0, obj.condition - ELECTRICITY_CONFIG.batteryWearPerHour * hoursElapsed);
    }
  }

  if (state.electricity.status !== 'ONLINE') {
    state.electricity.gridImportWatts = 0;
    state.electricity.batteryChargeWatts = 0;
    state.electricity.batteryDischargeWatts = 0;
    return;
  }

  const demandW = state.electricity.currentDemandWatts;
  const genW = dist.yardGenerationWatts;

  if (genW >= demandW) {
    // Excess generation charges batteries for free
    const excessW = genW - demandW;
    let remainingChargeW = Math.min(excessW, dist.batteryMaxChargeWatts);
    let actualChargeW = 0;

    for (const bat of batteries) {
      if (remainingChargeW <= 0) break;
      const def = POWER_EQUIPMENT_MAP[bat.definitionId];
      if (!def) continue;
      const condFactor = Math.max(0.2, bat.condition / 100);
      const maxCap = (def.storageKwh ?? 0) * condFactor;
      const currentStored = bat.storedKwh ?? 0;
      const roomKwh = Math.max(0, maxCap - currentStored);
      if (roomKwh <= 0) continue;

      const batChargeW = Math.min(remainingChargeW, def.maxChargeWatts ?? 0);
      const eff = def.roundTripEfficiency ?? 0.92;
      const addedKwh = Math.min(roomKwh, (batChargeW / 1000) * hoursElapsed * eff);
      bat.storedKwh = Number((currentStored + addedKwh).toFixed(4));
      const usedW = (addedKwh / Math.max(1e-6, hoursElapsed * eff)) * 1000;
      actualChargeW += usedW;
      remainingChargeW -= usedW;
    }

    state.electricity.batteryChargeWatts = Math.round(actualChargeW);
    state.electricity.batteryDischargeWatts = 0;
    state.electricity.gridImportWatts = 0;
  } else {
    // Deficit above yard generation: use utility headroom smoothly, discharge batteries on peak overflow
    let deficitW = demandW - genW;
    let actualDischargeW = 0;
    let actualChargeW = 0;

    // Discharge batteries first ONLY for demand exceeding utility capacity (prevents blackouts)
    const utilityHeadroom = dist.utilityCapacityWatts;
    const peakOverflowW = Math.max(0, deficitW - utilityHeadroom);
    let needFromBatteryW = peakOverflowW;

    for (const bat of batteries) {
      if (needFromBatteryW <= 0) break;
      const def = POWER_EQUIPMENT_MAP[bat.definitionId];
      if (!def) continue;
      const currentStored = bat.storedKwh ?? 0;
      if (currentStored <= 0) continue;

      const maxBatW = Math.min(needFromBatteryW, def.maxDischargeWatts ?? 0);
      const drawnKwh = Math.min(currentStored, (maxBatW / 1000) * hoursElapsed);
      bat.storedKwh = Number(Math.max(0, currentStored - drawnKwh).toFixed(4));
      const providedW = (drawnKwh / Math.max(1e-6, hoursElapsed)) * 1000;
      actualDischargeW += providedW;
      needFromBatteryW = Math.max(0, needFromBatteryW - providedW);
      deficitW = Math.max(0, deficitW - providedW);
    }

    let gridImportW = Math.min(utilityHeadroom, deficitW);

    // Off-peak UPS trickle charge when plenty of utility capacity is spare
    const spareUtilityW = Math.max(0, utilityHeadroom - gridImportW - 150);
    if (spareUtilityW > 0 && dist.batteryMaxChargeWatts > 0) {
      let remainingTrickleW = Math.min(spareUtilityW * 0.5, dist.batteryMaxChargeWatts);
      for (const bat of batteries) {
        if (remainingTrickleW <= 0) break;
        const def = POWER_EQUIPMENT_MAP[bat.definitionId];
        if (!def) continue;
        const condFactor = Math.max(0.2, bat.condition / 100);
        const maxCap = (def.storageKwh ?? 0) * condFactor;
        const currentStored = bat.storedKwh ?? 0;
        const roomKwh = Math.max(0, maxCap * 0.85 - currentStored);
        if (roomKwh <= 0) continue;

        const batChargeW = Math.min(remainingTrickleW, def.maxChargeWatts ?? 0);
        const eff = def.roundTripEfficiency ?? 0.92;
        const addedKwh = Math.min(roomKwh, (batChargeW / 1000) * hoursElapsed * eff);
        bat.storedKwh = Number((currentStored + addedKwh).toFixed(4));
        const usedW = (addedKwh / Math.max(1e-6, hoursElapsed * eff)) * 1000;
        actualChargeW += usedW;
        remainingTrickleW -= usedW;
      }
      gridImportW += actualChargeW;
    }

    state.electricity.batteryChargeWatts = Math.round(actualChargeW);
    state.electricity.batteryDischargeWatts = Math.round(actualDischargeW);
    state.electricity.gridImportWatts = Math.round(gridImportW);
    state.electricity.currentMonthGridImportKwh = Math.max(
      0,
      state.electricity.currentMonthGridImportKwh + (gridImportW / 1000) * hoursElapsed,
    );
  }

  state.electricity.currentMonthKwh = Math.max(
    0,
    state.electricity.currentMonthKwh + (demandW / 1000) * hoursElapsed,
  );

  // Sync updated battery snapshot
  const afterDist = computePowerDistribution(state);
  state.electricity.batteryStoredKwh = afterDist.batteryStoredKwh;
  state.electricity.batteryCapacityKwh = afterDist.batteryCapacityKwh;
}
