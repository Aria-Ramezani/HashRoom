import { RESALE_CONFIG } from '../data/balance';
import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { RACK_MAP } from '../data/racks';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { formatDateLabel } from '../game/GameClock';
import { generateId } from '../game/GameState';
import type { GameState } from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';
import { pushNotification } from './NotificationSystem';
import { getActiveProperty } from './PropertySystem';
import { recordRevenue } from './StatsHelper';

export interface ResaleQuote {
  originalPrice: number;
  conditionPct: number;
  operatingHours: number;
  repairsCount: number;
  ageHours: number;
  depreciationRate: number; // clamped 0.20 .. 0.50
  salePrice: number;
}

/**
 * Calculates resale valuation between 50% and 80% of original purchase price
 * (depreciation clamped between 20% and 50%).
 */
export function calculateResaleQuote(params: {
  originalPrice: number;
  conditionPct: number;
  operatingHours: number;
  repairsCount: number;
  ageHours: number;
}): ResaleQuote {
  const originalPrice = Math.max(0, params.originalPrice);
  const conditionPct = Math.max(0, Math.min(100, params.conditionPct));
  const operatingHours = Math.max(0, params.operatingHours);
  const repairsCount = Math.max(0, params.repairsCount);
  const ageHours = Math.max(0, params.ageHours);

  const ageFactor =
    Math.min(1, ageHours / RESALE_CONFIG.ageHoursForMax) * RESALE_CONFIG.maxAgeFactor;
  const usageFactor =
    Math.min(1, operatingHours / RESALE_CONFIG.operatingHoursForMax) *
    RESALE_CONFIG.maxUsageFactor;
  const conditionFactor =
    ((100 - conditionPct) / 100) * RESALE_CONFIG.maxConditionFactor;
  const repairFactor = Math.min(
    RESALE_CONFIG.maxRepairFactor,
    repairsCount * RESALE_CONFIG.repairFactorPerRepair,
  );

  const rawDiscount =
    RESALE_CONFIG.baseDiscount +
    ageFactor +
    usageFactor +
    conditionFactor +
    repairFactor;

  const depreciationRate = Math.max(
    RESALE_CONFIG.minDepreciation,
    Math.min(RESALE_CONFIG.maxDepreciation, Number(rawDiscount.toFixed(4))),
  );
  const salePrice = Number((originalPrice * (1 - depreciationRate)).toFixed(2));

  return {
    originalPrice,
    conditionPct,
    operatingHours,
    repairsCount,
    ageHours,
    depreciationRate,
    salePrice,
  };
}

function recordAssetSale(
  state: GameState,
  itemName: string,
  category: string,
  quote: ResaleQuote,
): void {
  state.cash = Number((state.cash + quote.salePrice).toFixed(8));
  state.stats.totalMoneyEarned += quote.salePrice;
  state.stats.totalEquipmentSoldValue =
    (state.stats.totalEquipmentSoldValue ?? 0) + quote.salePrice;
  recordRevenue(state, 'assetSales', quote.salePrice);

  state.equipmentSales.unshift({
    id: generateId('sale'),
    itemName,
    category,
    originalPrice: quote.originalPrice,
    salePrice: quote.salePrice,
    depreciationPct: Math.round(quote.depreciationRate * 100),
    timestampMinutes: state.time.totalMinutes,
    dateLabel: formatDateLabel(state.time),
  });
  if (state.equipmentSales.length > 100) {
    state.equipmentSales.length = 100;
  }

  eventBus.emit('sound:play', { key: 'sell' });
  pushNotification(
    state,
    'Asset Sold',
    `Sold ${itemName} for $${quote.salePrice.toFixed(2)} (${Math.round(quote.depreciationRate * 100)}% depreciation).`,
    'success',
    {
      titleKey: 'notif.assetSoldTitle',
      messageKey: 'notif.assetSoldMsg',
      messageVars: {
        name: itemName,
        price: quote.salePrice.toFixed(2),
        pct: Math.round(quote.depreciationRate * 100),
      },
    },
  );
}

/**
 * Quotes resale value for a mining machine by instanceId.
 */
export function quoteMachineResale(state: GameState, machineId: string): ResaleQuote | null {
  const m = state.machinesById[machineId];
  if (!m) return null;
  const def = MACHINE_MAP[m.definitionId];
  const originalPrice = m.purchasedPrice ?? def?.price ?? 0;
  const ageHours = Math.max(0, (state.time.totalMinutes - (m.purchasedAtMinutes ?? 0)) / 60);
  return calculateResaleQuote({
    originalPrice,
    conditionPct: m.durability,
    operatingHours: m.operatingHours ?? 0,
    repairsCount: m.repairsCount ?? 0,
    ageHours,
  });
}

/**
 * Sells a mining machine (shutting down & detaching from rack if placed, or removing from inventory).
 * Prevents double-selling by deleting from machinesById atomically.
 */
export function sellMachine(
  state: GameState,
  machineId: string,
): { ok: boolean; salePrice?: number; error?: string } {
  const m = state.machinesById[machineId];
  if (!m) return { ok: false, error: 'Machine not found or already sold.' };
  const quote = quoteMachineResale(state, machineId);
  if (!quote) return { ok: false, error: 'Cannot appraise machine.' };

  const def = MACHINE_MAP[m.definitionId];
  // Shut down and remove from any rack slot across all properties
  m.enabled = false;
  for (const prop of state.properties) {
    for (const floor of prop.floors) {
      for (const obj of floor.objects) {
        if (obj.category === 'rack' && obj.slots) {
          for (let i = 0; i < obj.slots.length; i++) {
            if (obj.slots[i] === machineId) {
              obj.slots[i] = null;
            }
          }
        }
      }
    }
  }

  // Remove from inventory if there
  const invIdx = state.inventory.machines.findIndex((im) => im.instanceId === machineId);
  if (invIdx >= 0) state.inventory.machines.splice(invIdx, 1);

  delete state.machinesById[machineId];
  recordAssetSale(state, def?.name ?? m.definitionId, 'machine', quote);
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);

  return { ok: true, salePrice: quote.salePrice };
}

/**
 * Quotes a placed floor object or inventory item.
 */
export function quotePlacedObjectResale(
  state: GameState,
  obj: {
    definitionId: string;
    category: string;
    purchasedPrice?: number;
    purchasedAtMinutes?: number;
    operatingHours?: number;
    repairsCount?: number;
    condition?: number;
  },
): ResaleQuote {
  let price = obj.purchasedPrice ?? 0;
  if (!price) {
    price =
      RACK_MAP[obj.definitionId]?.price ??
      COOLING_MAP[obj.definitionId]?.price ??
      DECORATION_MAP[obj.definitionId]?.price ??
      WORKSTATION_MAP[obj.definitionId]?.price ??
      POWER_EQUIPMENT_MAP[obj.definitionId]?.price ??
      0;
  }
  const ageHours = Math.max(
    0,
    (state.time.totalMinutes - (obj.purchasedAtMinutes ?? 0)) / 60,
  );
  return calculateResaleQuote({
    originalPrice: price,
    conditionPct: obj.condition ?? 100,
    operatingHours: obj.operatingHours ?? 0,
    repairsCount: obj.repairsCount ?? 0,
    ageHours,
  });
}

/**
 * Sells a placed object from a floor (racks must be empty or their machines are cleanly moved to inventory first).
 */
export function sellPlacedObject(
  state: GameState,
  floorId: string,
  instanceId: string,
): { ok: boolean; salePrice?: number; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) return { ok: false, error: 'Floor not found.' };

  const idx = floor.objects.findIndex((o) => o.instanceId === instanceId);
  if (idx < 0) return { ok: false, error: 'Object not found or already sold.' };

  const obj = floor.objects[idx];
  if (obj.category === 'workstation' && obj.assignedEmployeeId) {
    return {
      ok: false,
      error: 'Reassign or dismiss the employee using this desk before selling it.',
    };
  }

  // Move any mounted rack machines safely to inventory before removing rack
  if (obj.category === 'rack' && obj.slots) {
    for (const mId of obj.slots) {
      if (!mId) continue;
      const m = state.machinesById[mId];
      if (m) {
        m.enabled = false;
        if (!state.inventory.machines.some((im) => im.instanceId === mId)) {
          state.inventory.machines.push(m);
        }
      }
    }
  }

  const quote = quotePlacedObjectResale(state, obj);
  const name =
    RACK_MAP[obj.definitionId]?.name ??
    COOLING_MAP[obj.definitionId]?.name ??
    DECORATION_MAP[obj.definitionId]?.name ??
    WORKSTATION_MAP[obj.definitionId]?.name ??
    obj.definitionId;

  floor.objects.splice(idx, 1);
  recordAssetSale(state, name, obj.category, quote);
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);

  return { ok: true, salePrice: quote.salePrice };
}

/**
 * Sells a placed yard power or yard decoration object.
 */
export function sellYardObject(
  state: GameState,
  instanceId: string,
): { ok: boolean; salePrice?: number; error?: string } {
  const prop = getActiveProperty(state);
  if (!prop) return { ok: false, error: 'Active property not found.' };

  const idx = prop.yard.objects.findIndex((o) => o.instanceId === instanceId);
  if (idx < 0) return { ok: false, error: 'Yard object not found or already sold.' };

  const [obj] = prop.yard.objects.splice(idx, 1);
  const quote = quotePlacedObjectResale(state, obj);
  const name =
    POWER_EQUIPMENT_MAP[obj.definitionId]?.name ??
    DECORATION_MAP[obj.definitionId]?.name ??
    obj.definitionId;

  recordAssetSale(state, name, obj.category, quote);
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);

  return { ok: true, salePrice: quote.salePrice };
}

/**
 * Sells an unplaced item directly from inventory.
 */
export function sellInventoryItem(
  state: GameState,
  bucket: 'racks' | 'cooling' | 'decorations' | 'workstations' | 'wallDecor' | 'yardPower',
  instanceId: string,
): { ok: boolean; salePrice?: number; error?: string } {
  const arr = state.inventory[bucket];
  if (!arr) return { ok: false, error: 'Invalid inventory category.' };
  const idx = arr.findIndex((item) => item.instanceId === instanceId);
  if (idx < 0) return { ok: false, error: 'Item not found in inventory or already sold.' };

  const [item] = arr.splice(idx, 1);
  const quote = quotePlacedObjectResale(state, { ...item, category: bucket });
  const name =
    RACK_MAP[item.definitionId]?.name ??
    COOLING_MAP[item.definitionId]?.name ??
    DECORATION_MAP[item.definitionId]?.name ??
    WORKSTATION_MAP[item.definitionId]?.name ??
    POWER_EQUIPMENT_MAP[item.definitionId]?.name ??
    item.definitionId;

  recordAssetSale(state, name, bucket, quote);
  return { ok: true, salePrice: quote.salePrice };
}
