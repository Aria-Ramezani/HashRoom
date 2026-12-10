import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { RACK_MAP } from '../data/racks';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import type {
  FloorInstance,
  GameState,
  PlaceableCategory,
  PlacedObject,
  Rotation,
} from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';

export function isWallMountedItem(defId: string, category: PlaceableCategory): boolean {
  if (category === 'wall_decor') return true;
  if (category === 'cooling') {
    return COOLING_MAP[defId]?.mountType === 'wall';
  }
  if (category === 'decoration') {
    return Boolean(DECORATION_MAP[defId]?.wallMounted);
  }
  return false;
}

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
  } else if (category === 'workstation') {
    const def = WORKSTATION_MAP[defId];
    if (def) {
      width = def.width;
      height = def.height;
    }
  } else if (category === 'decoration' || category === 'wall_decor') {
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
 * Validates wall placement on back-left ('left') or back-right ('right') walls,
 * checking wall boundaries, door/panel/window clearance, and existing wall objects.
 */
export function canPlaceOnWall(
  floor: FloorInstance,
  defId: string,
  category: PlaceableCategory,
  wallSide: 'left' | 'right',
  wallU: number,
  wallZ = 34,
  ignoreInstanceId?: string,
): boolean {
  const fp = getObjectFootprint(defId, category, 0);
  const span = Math.max(1, fp.width);
  const wallMax = wallSide === 'left' ? floor.height : floor.width;

  if (wallU < 0.2 || wallU + span > wallMax - 0.2) {
    return false;
  }
  if (wallZ < 16 || wallZ > 56) {
    return false;
  }

  // Avoid door on its wall
  const doorOnRight = floor.doorY <= floor.doorX;
  const doorSide: 'left' | 'right' = doorOnRight ? 'right' : 'left';
  if (wallSide === doorSide) {
    const doorU = doorOnRight ? floor.doorX : floor.doorY;
    if (wallU < doorU + 1.15 && wallU + span > doorU - 0.15) {
      return false;
    }
  }

  // Avoid electrical panel on its wall
  const panelOnRight = floor.panelY <= floor.panelX;
  const panelSide: 'left' | 'right' = panelOnRight ? 'right' : 'left';
  if (wallSide === panelSide) {
    const panelU = panelOnRight ? floor.panelX : floor.panelY;
    if (wallU < panelU + 0.9 && wallU + span > panelU - 0.1) {
      return false;
    }
  }

  // Avoid night window on back-left wall (u = 2.0..4.0 when floor.height >= 5)
  if (wallSide === 'left' && floor.height >= 5) {
    if (wallU < 4.0 && wallU + span > 2.0) {
      return false;
    }
  }

  // Avoid overlapping other wall-mounted objects
  for (const obj of floor.objects) {
    if (ignoreInstanceId && obj.instanceId === ignoreInstanceId) continue;
    if (!obj.wallSide || obj.wallSide !== wallSide || obj.wallU === undefined) continue;
    const otherFp = getObjectFootprint(obj.definitionId, obj.category, 0);
    const otherSpan = Math.max(1, otherFp.width);
    if (wallU < obj.wallU + otherSpan && wallU + span > obj.wallU) {
      return false;
    }
  }

  return true;
}

/**
 * Checks whether a floor-standing object can be placed at (gridX, gridY) with the given rotation
 * without exceeding floor bounds, blocking the door/panel, or overlapping other floor objects.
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
  if (isWallMountedItem(defId, category)) {
    // Allow wall-mounted items if placed adjacent to either back wall
    if (gridX === 0 && gridY >= 0 && gridY < floor.height) {
      return canPlaceOnWall(floor, defId, category, 'left', gridY, 36, ignoreInstanceId);
    }
    if (gridY === 0 && gridX >= 0 && gridX < floor.width) {
      return canPlaceOnWall(floor, defId, category, 'right', gridX, 36, ignoreInstanceId);
    }
    return false;
  }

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
    // Wall-mounted items don't block floor tiles
    if (obj.wallSide) continue;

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
 * Places a rack, cooling unit, workstation, decoration, or wall decoration from inventory onto a floor.
 */
export function placeFromInventory(
  state: GameState,
  floorId: string,
  instanceId: string,
  category: PlaceableCategory,
  gridX: number,
  gridY: number,
  rotation: Rotation,
  wallCoords?: { wallSide: 'left' | 'right'; wallU: number; wallZ?: number },
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  let definitionId: string | undefined;
  let itemMeta: { purchasedPrice?: number; purchasedAtMinutes?: number; operatingHours?: number; repairsCount?: number } = {};
  let removeFromInventory: (() => void) | undefined;

  if (category === 'rack') {
    const idx = state.inventory.racks.findIndex((r) => r.instanceId === instanceId);
    if (idx >= 0) {
      const it = state.inventory.racks[idx];
      definitionId = it.definitionId;
      itemMeta = it;
      removeFromInventory = () => state.inventory.racks.splice(idx, 1);
    }
  } else if (category === 'cooling') {
    const idx = state.inventory.cooling.findIndex((c) => c.instanceId === instanceId);
    if (idx >= 0) {
      const it = state.inventory.cooling[idx];
      definitionId = it.definitionId;
      itemMeta = it;
      removeFromInventory = () => state.inventory.cooling.splice(idx, 1);
    }
  } else if (category === 'workstation') {
    const idx = state.inventory.workstations.findIndex((w) => w.instanceId === instanceId);
    if (idx >= 0) {
      const it = state.inventory.workstations[idx];
      definitionId = it.definitionId;
      itemMeta = it;
      removeFromInventory = () => state.inventory.workstations.splice(idx, 1);
    }
  } else if (category === 'wall_decor') {
    const idx = state.inventory.wallDecor.findIndex((d) => d.instanceId === instanceId);
    if (idx >= 0) {
      const it = state.inventory.wallDecor[idx];
      definitionId = it.definitionId;
      itemMeta = it;
      removeFromInventory = () => state.inventory.wallDecor.splice(idx, 1);
    }
  } else if (category === 'decoration') {
    const idx = state.inventory.decorations.findIndex((d) => d.instanceId === instanceId);
    if (idx >= 0) {
      const it = state.inventory.decorations[idx];
      definitionId = it.definitionId;
      itemMeta = it;
      removeFromInventory = () => state.inventory.decorations.splice(idx, 1);
    }
  }

  if (!definitionId || !removeFromInventory) {
    return { ok: false, error: 'Item not found in inventory.' };
  }

  const wallItem = isWallMountedItem(definitionId, category);
  let resolvedWall = wallCoords;
  if (wallItem && !resolvedWall) {
    if (gridX === 0) resolvedWall = { wallSide: 'left', wallU: gridY, wallZ: 36 };
    else if (gridY === 0) resolvedWall = { wallSide: 'right', wallU: gridX, wallZ: 36 };
  }

  if (wallItem) {
    if (
      !resolvedWall ||
      !canPlaceOnWall(
        floor,
        definitionId,
        category,
        resolvedWall.wallSide,
        resolvedWall.wallU,
        resolvedWall.wallZ ?? 36,
      )
    ) {
      return { ok: false, error: 'Cannot place wall-mounted object at this wall position.' };
    }
  } else if (!canPlaceObject(floor, definitionId, category, gridX, gridY, rotation)) {
    return { ok: false, error: 'Cannot place object at this location.' };
  }

  removeFromInventory();

  const placed: PlacedObject = {
    instanceId,
    definitionId,
    category,
    gridX: wallItem ? (resolvedWall!.wallSide === 'left' ? 0 : Math.floor(resolvedWall!.wallU)) : gridX,
    gridY: wallItem ? (resolvedWall!.wallSide === 'right' ? 0 : Math.floor(resolvedWall!.wallU)) : gridY,
    rotation,
    purchasedPrice: itemMeta.purchasedPrice,
    purchasedAtMinutes: itemMeta.purchasedAtMinutes ?? state.time.totalMinutes,
    operatingHours: itemMeta.operatingHours ?? 0,
    repairsCount: itemMeta.repairsCount ?? 0,
  };

  if (wallItem && resolvedWall) {
    placed.wallSide = resolvedWall.wallSide;
    placed.wallU = resolvedWall.wallU;
    placed.wallZ = resolvedWall.wallZ ?? 36;
  }

  if (category === 'rack') {
    const rackDef = RACK_MAP[definitionId];
    placed.slots = Array<string | null>(rackDef ? rackDef.capacity : 2).fill(null);
  } else if (category === 'cooling') {
    placed.enabled = true;
  } else if (category === 'workstation') {
    placed.assignedEmployeeId = null;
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
 * Moves an already-placed object to a new grid/wall position or rotation on the same floor.
 */
export function movePlacedObject(
  state: GameState,
  floorId: string,
  instanceId: string,
  gridX: number,
  gridY: number,
  rotation: Rotation,
  wallCoords?: { wallSide: 'left' | 'right'; wallU: number; wallZ?: number },
): { ok: boolean; error?: string } {
  const floor = state.floors.find((f) => f.instanceId === floorId);
  if (!floor) {
    return { ok: false, error: 'Floor not found.' };
  }

  const obj = floor.objects.find((o) => o.instanceId === instanceId);
  if (!obj) {
    return { ok: false, error: 'Placed object not found.' };
  }

  const wallItem = isWallMountedItem(obj.definitionId, obj.category);
  if (wallItem) {
    const resolved =
      wallCoords ??
      (gridX === 0
        ? { wallSide: 'left' as const, wallU: gridY, wallZ: obj.wallZ ?? 36 }
        : gridY === 0
          ? { wallSide: 'right' as const, wallU: gridX, wallZ: obj.wallZ ?? 36 }
          : null);
    if (
      !resolved ||
      !canPlaceOnWall(
        floor,
        obj.definitionId,
        obj.category,
        resolved.wallSide,
        resolved.wallU,
        resolved.wallZ ?? 36,
        obj.instanceId,
      )
    ) {
      return { ok: false, error: 'Cannot move wall object to this position.' };
    }
    obj.wallSide = resolved.wallSide;
    obj.wallU = resolved.wallU;
    obj.wallZ = resolved.wallZ ?? obj.wallZ ?? 36;
    obj.gridX = resolved.wallSide === 'left' ? 0 : Math.floor(resolved.wallU);
    obj.gridY = resolved.wallSide === 'right' ? 0 : Math.floor(resolved.wallU);
    eventBus.emit('sound:play', { key: 'place' });
    return { ok: true };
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
 * Releases workstation occupancy if assigned.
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
  const meta = {
    instanceId: obj.instanceId,
    definitionId: obj.definitionId,
    purchasedPrice: obj.purchasedPrice,
    purchasedAtMinutes: obj.purchasedAtMinutes,
    operatingHours: obj.operatingHours,
    repairsCount: obj.repairsCount,
  };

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
    state.inventory.racks.push(meta);
  } else if (obj.category === 'cooling') {
    state.inventory.cooling.push(meta);
  } else if (obj.category === 'workstation') {
    if (obj.assignedEmployeeId) {
      const emp = state.employees?.find((e) => e.instanceId === obj.assignedEmployeeId);
      if (emp) emp.workstationId = null;
    }
    state.inventory.workstations.push(meta);
  } else if (obj.category === 'wall_decor') {
    state.inventory.wallDecor.push(meta);
  } else {
    state.inventory.decorations.push(meta);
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
