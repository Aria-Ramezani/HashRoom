import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { RACK_MAP } from '../data/racks';
import { FLOOR_STYLE_MAP, WALLPAPER_STYLE_MAP } from '../data/styles';
import { WORKSTATION_MAP } from '../data/workstations';
import { MINING_CONFIG } from '../data/balance';
import { eventBus } from '../game/EventBus';
import { generateId } from '../game/GameState';
import type { GameState, MachineInstance } from '../types/game';
import { recordExpense } from './StatsHelper';

/**
 * Purchases a mining machine and adds it to inventory and machinesById.
 */
export function buyMachine(
  state: GameState,
  defId: string,
): { ok: boolean; instanceId?: string; error?: string } {
  const def = MACHINE_MAP[defId];
  if (!def) {
    return { ok: false, error: 'Unknown machine definition.' };
  }
  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'hardware', def.price);
  const instanceId = generateId('mach');
  const machine: MachineInstance = {
    instanceId,
    definitionId: def.id,
    enabled: true,
    durability: def.maxDurability,
    targetCoin: def.targetCoin,
    totalMined: 0,
    poolFeeRate: MINING_CONFIG.defaultPoolFeeRate,
    overheated: false,
    purchasedPrice: def.price,
    purchasedAtMinutes: state.time.totalMinutes,
    operatingHours: 0,
    repairsCount: 0,
  };

  state.machinesById[instanceId] = machine;
  state.inventory.machines.push(machine);
  state.stats.totalMachinesPurchased += 1;

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

/**
 * Purchases a mining rack and adds it to inventory.
 */
export function buyRack(
  state: GameState,
  defId: string,
): { ok: boolean; instanceId?: string; error?: string } {
  const def = RACK_MAP[defId];
  if (!def) {
    return { ok: false, error: 'Unknown rack definition.' };
  }
  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'hardware', def.price);
  const instanceId = generateId('rack');
  state.inventory.racks.push({
    instanceId,
    definitionId: def.id,
    purchasedPrice: def.price,
    purchasedAtMinutes: state.time.totalMinutes,
    operatingHours: 0,
    repairsCount: 0,
  });

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

/**
 * Purchases a cooling unit (floor or wall-mounted) and adds it to inventory.
 */
export function buyCooling(
  state: GameState,
  defId: string,
): { ok: boolean; instanceId?: string; error?: string } {
  const def = COOLING_MAP[defId];
  if (!def) {
    return { ok: false, error: 'Unknown cooling definition.' };
  }
  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'hardware', def.price);
  const instanceId = generateId('cool');
  state.inventory.cooling.push({
    instanceId,
    definitionId: def.id,
    purchasedPrice: def.price,
    purchasedAtMinutes: state.time.totalMinutes,
    operatingHours: 0,
    repairsCount: 0,
  });

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

/**
 * Purchases a decoration or wall decoration and adds it to the appropriate inventory list.
 */
export function buyDecoration(
  state: GameState,
  defId: string,
): { ok: boolean; instanceId?: string; error?: string } {
  const def = DECORATION_MAP[defId];
  if (!def) {
    return { ok: false, error: 'Unknown decoration definition.' };
  }
  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'hardware', def.price);
  const instanceId = generateId(def.wallMounted ? 'wall' : 'deco');
  const itemRef = {
    instanceId,
    definitionId: def.id,
    purchasedPrice: def.price,
    purchasedAtMinutes: state.time.totalMinutes,
    operatingHours: 0,
    repairsCount: 0,
  };

  if (def.wallMounted) {
    state.inventory.wallDecor.push(itemRef);
  } else {
    state.inventory.decorations.push(itemRef);
  }

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

/**
 * Purchases a workstation (office desk, technician bench, or trader desk) and adds it to inventory.
 */
export function buyWorkstation(
  state: GameState,
  defId: string,
): { ok: boolean; instanceId?: string; error?: string } {
  const def = WORKSTATION_MAP[defId];
  if (!def) {
    return { ok: false, error: 'Unknown workstation definition.' };
  }
  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'hardware', def.price);
  const instanceId = generateId('ws');
  state.inventory.workstations.push({
    instanceId,
    definitionId: def.id,
    purchasedPrice: def.price,
    purchasedAtMinutes: state.time.totalMinutes,
    operatingHours: 0,
    repairsCount: 0,
  });

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

/**
 * Unlocks (if not already owned) and applies a floor style to the specified floor.
 */
export function buyAndApplyFloorStyle(
  state: GameState,
  floorId: string,
  styleId: string,
): { ok: boolean; error?: string } {
  const def = FLOOR_STYLE_MAP[styleId];
  if (!def) return { ok: false, error: 'Unknown floor style.' };
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) return { ok: false, error: 'Floor not found.' };

  const alreadyOwned = state.ownedFloorStyles.includes(styleId);
  if (!alreadyOwned) {
    if (state.cash < def.price) return { ok: false, error: 'Insufficient cash.' };
    state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
    recordExpense(state, 'properties', def.price);
    state.ownedFloorStyles.push(styleId);
  }

  floor.floorStyleId = styleId;
  eventBus.emit('sound:play', { key: alreadyOwned ? 'click' : 'buy' });
  return { ok: true };
}

/**
 * Unlocks (if not already owned) and applies a wallpaper style to the specified floor.
 */
export function buyAndApplyWallpaper(
  state: GameState,
  floorId: string,
  wallpaperId: string,
): { ok: boolean; error?: string } {
  const def = WALLPAPER_STYLE_MAP[wallpaperId];
  if (!def) return { ok: false, error: 'Unknown wallpaper style.' };
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) return { ok: false, error: 'Floor not found.' };

  const alreadyOwned = state.ownedWallpapers.includes(wallpaperId);
  if (!alreadyOwned) {
    if (state.cash < def.price) return { ok: false, error: 'Insufficient cash.' };
    state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
    recordExpense(state, 'properties', def.price);
    state.ownedWallpapers.push(wallpaperId);
  }

  floor.wallpaperStyleId = wallpaperId;
  eventBus.emit('sound:play', { key: alreadyOwned ? 'click' : 'buy' });
  return { ok: true };
}

/**
 * Purchases food items and adds them to inventory.foods.
 */
export function buyFood(
  state: GameState,
  defId: string,
  qty = 1,
): { ok: boolean; error?: string } {
  const def = FOOD_MAP[defId];
  if (!def) {
    return { ok: false, error: 'Unknown food item.' };
  }
  if (!Number.isInteger(qty) || qty <= 0) {
    return { ok: false, error: 'Invalid quantity.' };
  }

  const totalCost = def.price * qty;
  if (state.cash < totalCost) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  state.cash = Math.max(0, Number((state.cash - totalCost).toFixed(8)));
  recordExpense(state, 'foodAndMedical', totalCost);
  state.inventory.foods[def.id] = (state.inventory.foods[def.id] ?? 0) + qty;

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true };
}
