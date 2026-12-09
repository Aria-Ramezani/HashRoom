import { FLOOR_MAP, ROOM_UPGRADE_MAP } from '../data/floors';
import { eventBus } from '../game/EventBus';
import { generateId } from '../game/GameState';
import type { FloorInstance, GameState } from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';
import { pushNotification } from './NotificationSystem';

/**
 * Purchases a new floor, adds it to state.floors, and switches activeFloorId to it.
 */
export function buyFloor(
  state: GameState,
  floorDefId: string,
): { ok: boolean; floorId?: string; error?: string } {
  const def = FLOOR_MAP[floorDefId];
  if (!def) {
    return { ok: false, error: 'Unknown floor definition.' };
  }

  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash to purchase this floor.' };
  }

  state.cash -= def.price;

  const newFloor: FloorInstance = {
    instanceId: generateId('floor'),
    definitionId: def.id,
    name: def.name,
    width: def.width,
    height: def.height,
    doorX: 0,
    doorY: Math.floor(def.height / 2),
    panelX: 0,
    panelY: 1,
    objects: [],
    temperature: def.ambientTemp,
    upgrades: [],
  };

  state.floors.push(newFloor);
  state.activeFloorId = newFloor.instanceId;

  eventBus.emit('floor:changed', { floorId: newFloor.instanceId });
  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'New Floor Purchased',
    `Acquired ${def.name} (${def.width}x${def.height}).`,
    'success',
  );

  return { ok: true, floorId: newFloor.instanceId };
}

/**
 * Switches the active floor if the floorId exists in state.floors.
 */
export function switchFloor(state: GameState, floorId: string): boolean {
  const exists = state.floors.some((f) => f.instanceId === floorId);
  if (!exists) return false;

  state.activeFloorId = floorId;
  eventBus.emit('floor:changed', { floorId });
  return true;
}

/**
 * Purchases and installs a room upgrade on a specific floor.
 */
export function buyRoomUpgrade(
  state: GameState,
  floorId: string,
  upgradeId: string,
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  const upgrade = ROOM_UPGRADE_MAP[upgradeId];
  if (!upgrade) {
    return { ok: false, error: 'Unknown room upgrade.' };
  }

  if (floor.upgrades.includes(upgradeId)) {
    return { ok: false, error: 'This upgrade is already installed on this floor.' };
  }

  if (state.cash < upgrade.price) {
    return { ok: false, error: 'Insufficient cash for this upgrade.' };
  }

  state.cash -= upgrade.price;
  floor.upgrades.push(upgradeId);

  if (upgrade.effectType === 'wiring') {
    recalculatePowerDemand(state);
    evaluatePowerStatus(state);
  }

  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Room Upgraded',
    `Installed ${upgrade.name} on ${floor.name}.`,
    'success',
  );

  return { ok: true };
}
