import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { RACK_MAP } from '../data/racks';
import { MINING_CONFIG } from '../data/balance';
import { eventBus } from '../game/EventBus';
import { generateId } from '../game/GameState';
import type { GameState, MachineInstance } from '../types/game';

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

  state.cash -= def.price;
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

  state.cash -= def.price;
  const instanceId = generateId('rack');
  state.inventory.racks.push({ instanceId, definitionId: def.id });

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

/**
 * Purchases a cooling unit and adds it to inventory.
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

  state.cash -= def.price;
  const instanceId = generateId('cool');
  state.inventory.cooling.push({ instanceId, definitionId: def.id });

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

/**
 * Purchases a decoration item and adds it to inventory.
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

  state.cash -= def.price;
  const instanceId = generateId('deco');
  state.inventory.decorations.push({ instanceId, definitionId: def.id });

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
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

  state.cash -= totalCost;
  state.inventory.foods[def.id] = (state.inventory.foods[def.id] ?? 0) + qty;

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true };
}
