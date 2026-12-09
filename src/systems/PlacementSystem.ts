import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { RACK_MAP } from '../data/racks';
import { eventBus } from '../game/EventBus';
import type {
  FloorInstance,
  GameState,
  PlaceableCategory,
  PlacedObject,
  Rotation,
} from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';

/**
 * Returns the grid footprint (width, height) of an object given its definition and rotation.
 */
export function getObjectFootprint(
  defId: string,
  category: PlaceableCategory,
  rotation: Rotation,
): { width: number; height: number } {
  let width = 1;
  let height = 1;

  if (category === 'rack') {
    const def = RACK_MAP[defId];
    if (def) {
      width = def.width;
      height = def.height;
    }
  } else if (category === 'cooling') {
    const def = COOLING_MAP[defId];
    if (def) {
      width = def.width;
      height = def.height;
    }
  } else if (category === 'decoration') {
    const def = DECORATION_MAP[defId];
    if (def) {
      width = def.width;
      height = def.height;
    }
  }

  if (rotation === 90 || rotation === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * Checks whether an object can be placed at (gridX, gridY) with the given rotation
 * without exceeding floor bounds, blocking the door/panel, or overlapping other objects.
 */
export function canPlaceObject(
  floor: FloorInstance,
  defId: string,
  category: PlaceableCategory,
  gridX: number,
  gridY: number,
  rotation: Rotation,
  ignoreInstanceId?: string,
): boolean {
  const { width, height } = getObjectFootprint(defId, category, rotation);

  if (
    gridX < 0 ||
    gridY < 0 ||
    gridX + width > floor.width ||
    gridY + height > floor.height
  ) {
    return false;
  }

  const endX = gridX + width;
  const endY = gridY + height;

  if (
    floor.doorX >= gridX &&
    floor.doorX < endX &&
    floor.doorY >= gridY &&
    floor.doorY < endY
  ) {
    return false;
  }

  if (
    floor.panelX >= gridX &&
    floor.panelX < endX &&
    floor.panelY >= gridY &&
    floor.panelY < endY
  ) {
    return false;
  }

  for (const obj of floor.objects) {
    if (ignoreInstanceId && obj.instanceId === ignoreInstanceId) {
      continue;
    }
    const other = getObjectFootprint(obj.definitionId, obj.category, obj.rotation);
    const otherEndX = obj.gridX + other.width;
    const otherEndY = obj.gridY + other.height;

    const overlapsX = gridX < otherEndX && endX > obj.gridX;
    const overlapsY = gridY < otherEndY && endY > obj.gridY;
    if (overlapsX && overlapsY) {
      return false;
    }
  }

  return true;
}

/**
 * Places a rack, cooling unit, or decoration from inventory onto a floor.
 */
export function placeFromInventory(
  state: GameState,
  floorId: string,
  instanceId: string,
  category: PlaceableCategory,
  gridX: number,
  gridY: number,
  rotation: Rotation,
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  let definitionId: string | undefined;
  let removeFromInventory: (() => void) | undefined;

  if (category === 'rack') {
    const idx = state.inventory.racks.findIndex((r) => r.instanceId === instanceId);
    if (idx >= 0) {
      definitionId = state.inventory.racks[idx].definitionId;
      removeFromInventory = () => state.inventory.racks.splice(idx, 1);
    }
  } else if (category === 'cooling') {
    const idx = state.inventory.cooling.findIndex((c) => c.instanceId === instanceId);
    if (idx >= 0) {
      definitionId = state.inventory.cooling[idx].definitionId;
      removeFromInventory = () => state.inventory.cooling.splice(idx, 1);
    }
  } else if (category === 'decoration') {
    const idx = state.inventory.decorations.findIndex((d) => d.instanceId === instanceId);
    if (idx >= 0) {
      definitionId = state.inventory.decorations[idx].definitionId;
      removeFromInventory = () => state.inventory.decorations.splice(idx, 1);
    }
  }

  if (!definitionId || !removeFromInventory) {
    return { ok: false, error: 'Item not found in inventory.' };
  }

  if (!canPlaceObject(floor, definitionId, category, gridX, gridY, rotation)) {
    return { ok: false, error: 'Cannot place object at this location.' };
  }

  removeFromInventory();

  const placed: PlacedObject = {
    instanceId,
    definitionId,
    category,
    gridX,
    gridY,
    rotation,
  };

  if (category === 'rack') {
    const rackDef = RACK_MAP[definitionId];
    placed.slots = Array<string | null>(rackDef ? rackDef.capacity : 2).fill(null);
  } else if (category === 'cooling') {
    placed.enabled = true;
  }

  floor.objects.push(placed);

  if (category === 'cooling') {
    recalculatePowerDemand(state);
    evaluatePowerStatus(state);
  }

  eventBus.emit('sound:play', { key: 'place' });
  return { ok: true };
}

/**
 * Moves an already-placed object to a new grid position/rotation on the same floor.
 */
export function movePlacedObject(
  state: GameState,
  floorId: string,
  instanceId: string,
  gridX: number,
  gridY: number,
  rotation: Rotation,
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  const obj = floor.objects.find((o) => o.instanceId === instanceId);
  if (!obj) {
    return { ok: false, error: 'Placed object not found.' };
  }

  if (
    !canPlaceObject(
      floor,
      obj.definitionId,
      obj.category,
      gridX,
      gridY,
      rotation,
      obj.instanceId,
    )
  ) {
    return { ok: false, error: 'Cannot move object to this location.' };
  }

  obj.gridX = gridX;
  obj.gridY = gridY;
  obj.rotation = rotation;

  eventBus.emit('sound:play', { key: 'place' });
  return { ok: true };
}

/**
 * Removes a placed object from a floor back to inventory (including any machines inside a rack).
 */
export function removePlacedToInventory(
  state: GameState,
  floorId: string,
  instanceId: string,
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  const idx = floor.objects.findIndex((o) => o.instanceId === instanceId);
  if (idx < 0) {
    return { ok: false, error: 'Placed object not found.' };
  }

  const [obj] = floor.objects.splice(idx, 1);

  if (obj.category === 'rack') {
    for (const machineId of obj.slots ?? []) {
      if (!machineId) continue;
      const machine = state.machinesById[machineId];
      if (
        machine &&
        !state.inventory.machines.some((m) => m.instanceId === machineId)
      ) {
        state.inventory.machines.push(machine);
      }
    }
    state.inventory.racks.push({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
    });
  } else if (obj.category === 'cooling') {
    state.inventory.cooling.push({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
    });
  } else if (obj.category === 'decoration') {
    state.inventory.decorations.push({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
    });
  }

  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'click' });
  return { ok: true };
}

/**
 * Installs a machine from inventory into a specific rack slot.
 */
export function installMachineInRack(
  state: GameState,
  floorId: string,
  rackInstanceId: string,
  slotIndex: number,
  machineInstanceId: string,
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  const rack = floor.objects.find(
    (o) => o.instanceId === rackInstanceId && o.category === 'rack',
  );
  if (!rack || !rack.slots) {
    return { ok: false, error: 'Rack not found.' };
  }

  if (slotIndex < 0 || slotIndex >= rack.slots.length) {
    return { ok: false, error: 'Invalid rack slot.' };
  }

  if (rack.slots[slotIndex] !== null) {
    return { ok: false, error: 'Rack slot is already occupied.' };
  }

  const machineIdx = state.inventory.machines.findIndex(
    (m) => m.instanceId === machineInstanceId,
  );
  if (machineIdx < 0) {
    return { ok: false, error: 'Machine not found in inventory.' };
  }

  state.inventory.machines.splice(machineIdx, 1);
  rack.slots[slotIndex] = machineInstanceId;

  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'place' });
  return { ok: true };
}

/**
 * Removes a machine from a rack slot and returns it to inventory.
 */
export function removeMachineFromRack(
  state: GameState,
  floorId: string,
  rackInstanceId: string,
  slotIndex: number,
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  const rack = floor.objects.find(
    (o) => o.instanceId === rackInstanceId && o.category === 'rack',
  );
  if (!rack || !rack.slots) {
    return { ok: false, error: 'Rack not found.' };
  }

  if (slotIndex < 0 || slotIndex >= rack.slots.length) {
    return { ok: false, error: 'Invalid rack slot.' };
  }

  const machineId = rack.slots[slotIndex];
  if (!machineId) {
    return { ok: false, error: 'Rack slot is already empty.' };
  }

  rack.slots[slotIndex] = null;
  const machine = state.machinesById[machineId];
  if (
    machine &&
    !state.inventory.machines.some((m) => m.instanceId === machineId)
  ) {
    state.inventory.machines.push(machine);
  }

  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'click' });
  return { ok: true };
}

/**
 * Toggles a placed cooling unit on or off and updates power demand.
 */
export function toggleCooling(
  state: GameState,
  floorId: string,
  coolingInstanceId: string,
): boolean {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) return false;

  const cooling = floor.objects.find(
    (o) => o.instanceId === coolingInstanceId && o.category === 'cooling',
  );
  if (!cooling) return false;

  cooling.enabled = cooling.enabled === false;
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'click' });
  return true;
}
