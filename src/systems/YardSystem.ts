import { DECORATION_MAP } from '../data/decorations';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { PROPERTY_MAP } from '../data/properties';
import { eventBus } from '../game/EventBus';
import { generateId } from '../game/GameState';
import type {
  GameState,
  PropertyInstance,
  Rotation,
  YardPlacedObject,
  YardState,
} from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';
import { pushNotification } from './NotificationSystem';
import { recordExpense } from './StatsHelper';

export function getActiveProperty(state: GameState): PropertyInstance | undefined {
  return (
    state.properties.find((p) => p.instanceId === state.activePropertyId) ??
    state.properties[0]
  );
}

export function getYardFootprint(
  defId: string,
  category: 'yard_power' | 'yard_decor',
  rotation: Rotation,
): { width: number; height: number } {
  let width = 1;
  let height = 1;

  if (category === 'yard_power') {
    const def = POWER_EQUIPMENT_MAP[defId];
    if (def) {
      width = def.width;
      height = def.height;
    }
  } else {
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

export function canPlaceInYard(
  yard: YardState,
  defId: string,
  category: 'yard_power' | 'yard_decor',
  gridX: number,
  gridY: number,
  rotation: Rotation,
  ignoreInstanceId?: string,
): boolean {
  const { width, height } = getYardFootprint(defId, category, rotation);
  if (
    gridX < 0 ||
    gridY < 0 ||
    gridX + width > yard.width ||
    gridY + height > yard.height
  ) {
    return false;
  }

  const endX = gridX + width;
  const endY = gridY + height;

  // Keep house door & electrical junction clear
  if (
    yard.houseDoorX >= gridX &&
    yard.houseDoorX < endX &&
    yard.houseDoorY >= gridY &&
    yard.houseDoorY < endY
  ) {
    return false;
  }
  if (
    yard.junctionX >= gridX &&
    yard.junctionX < endX &&
    yard.junctionY >= gridY &&
    yard.junctionY < endY
  ) {
    return false;
  }

  // Keep parking slots (2x2 bays) clear
  for (const slot of yard.parkingSlots) {
    const sEndX = slot.gridX + 2;
    const sEndY = slot.gridY + 2;
    if (gridX < sEndX && endX > slot.gridX && gridY < sEndY && endY > slot.gridY) {
      return false;
    }
  }

  // Keep helipad (3x3 pad) clear if present
  if (yard.helipad) {
    const hEndX = yard.helipad.gridX + 3;
    const hEndY = yard.helipad.gridY + 3;
    if (
      gridX < hEndX &&
      endX > yard.helipad.gridX &&
      gridY < hEndY &&
      endY > yard.helipad.gridY
    ) {
      return false;
    }
  }

  // Check existing yard objects
  for (const obj of yard.objects) {
    if (ignoreInstanceId && obj.instanceId === ignoreInstanceId) continue;
    const other = getYardFootprint(obj.definitionId, obj.category, obj.rotation);
    const oEndX = obj.gridX + other.width;
    const oEndY = obj.gridY + other.height;
    if (gridX < oEndX && endX > obj.gridX && gridY < oEndY && endY > obj.gridY) {
      return false;
    }
  }

  return true;
}

export function buyPowerEquipment(
  state: GameState,
  defId: string,
): { ok: boolean; instanceId?: string; error?: string } {
  const def = POWER_EQUIPMENT_MAP[defId];
  if (!def) {
    return { ok: false, error: 'Unknown power equipment.' };
  }

  const prop = getActiveProperty(state);
  const propDef = prop ? PROPERTY_MAP[prop.definitionId] : undefined;
  const tier = propDef?.tier ?? 1;
  if (def.requiredPropertyTier && tier < def.requiredPropertyTier) {
    return {
      ok: false,
      error: `Requires Property Tier ${def.requiredPropertyTier}+.`,
    };
  }

  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'hardware', def.price);
  const instanceId = generateId('pwr');
  state.inventory.yardPower.push({
    instanceId,
    definitionId: def.id,
    purchasedPrice: def.price,
    purchasedAtMinutes: state.time.totalMinutes,
    operatingHours: 0,
    repairsCount: 0,
    condition: 100,
  });

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, instanceId };
}

export function placeYardPowerFromInventory(
  state: GameState,
  instanceId: string,
  gridX: number,
  gridY: number,
  rotation: Rotation,
): { ok: boolean; error?: string } {
  const prop = getActiveProperty(state);
  if (!prop) return { ok: false, error: 'Active property not found.' };

  const idx = state.inventory.yardPower.findIndex((i) => i.instanceId === instanceId);
  if (idx < 0) return { ok: false, error: 'Power equipment not found in inventory.' };

  const item = state.inventory.yardPower[idx];
  const def = POWER_EQUIPMENT_MAP[item.definitionId];
  if (!def) return { ok: false, error: 'Unknown power equipment definition.' };

  if (!canPlaceInYard(prop.yard, item.definitionId, 'yard_power', gridX, gridY, rotation)) {
    return { ok: false, error: 'Cannot place equipment at this yard location.' };
  }

  state.inventory.yardPower.splice(idx, 1);

  const placed: YardPlacedObject = {
    instanceId: item.instanceId,
    definitionId: item.definitionId,
    category: 'yard_power',
    gridX,
    gridY,
    rotation,
    enabled: true,
    condition: item.condition ?? 100,
    storedKwh: def.type === 'battery' ? 0 : undefined,
    purchasedPrice: item.purchasedPrice ?? def.price,
    purchasedAtMinutes: item.purchasedAtMinutes ?? state.time.totalMinutes,
    operatingHours: item.operatingHours ?? 0,
    repairsCount: item.repairsCount ?? 0,
  };

  prop.yard.objects.push(placed);
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'place' });
  return { ok: true };
}

export function placeYardDecorFromInventory(
  state: GameState,
  instanceId: string,
  gridX: number,
  gridY: number,
  rotation: Rotation,
): { ok: boolean; error?: string } {
  const prop = getActiveProperty(state);
  if (!prop) return { ok: false, error: 'Active property not found.' };

  const idx = state.inventory.decorations.findIndex((i) => i.instanceId === instanceId);
  if (idx < 0) return { ok: false, error: 'Decoration not found in inventory.' };

  const item = state.inventory.decorations[idx];
  const def = DECORATION_MAP[item.definitionId];
  if (!def || !def.outdoorOnly) {
    return { ok: false, error: 'Item is not an outdoor yard decoration.' };
  }

  if (!canPlaceInYard(prop.yard, item.definitionId, 'yard_decor', gridX, gridY, rotation)) {
    return { ok: false, error: 'Cannot place decoration at this yard location.' };
  }

  state.inventory.decorations.splice(idx, 1);
  prop.yard.objects.push({
    instanceId: item.instanceId,
    definitionId: item.definitionId,
    category: 'yard_decor',
    gridX,
    gridY,
    rotation,
    enabled: true,
    condition: 100,
    purchasedPrice: item.purchasedPrice ?? def.price,
    purchasedAtMinutes: item.purchasedAtMinutes ?? state.time.totalMinutes,
    operatingHours: item.operatingHours ?? 0,
    repairsCount: item.repairsCount ?? 0,
  });

  eventBus.emit('sound:play', { key: 'place' });
  return { ok: true };
}

export function moveYardObject(
  state: GameState,
  instanceId: string,
  gridX: number,
  gridY: number,
  rotation: Rotation,
): { ok: boolean; error?: string } {
  const prop = getActiveProperty(state);
  if (!prop) return { ok: false, error: 'Active property not found.' };

  const obj = prop.yard.objects.find((o) => o.instanceId === instanceId);
  if (!obj) return { ok: false, error: 'Yard object not found.' };

  if (!canPlaceInYard(prop.yard, obj.definitionId, obj.category, gridX, gridY, rotation, obj.instanceId)) {
    return { ok: false, error: 'Cannot move yard object to this location.' };
  }

  obj.gridX = gridX;
  obj.gridY = gridY;
  obj.rotation = rotation;
  eventBus.emit('sound:play', { key: 'place' });
  return { ok: true };
}

export function removeYardObjectToInventory(
  state: GameState,
  instanceId: string,
): { ok: boolean; error?: string } {
  const prop = getActiveProperty(state);
  if (!prop) return { ok: false, error: 'Active property not found.' };

  const idx = prop.yard.objects.findIndex((o) => o.instanceId === instanceId);
  if (idx < 0) return { ok: false, error: 'Yard object not found.' };

  const [obj] = prop.yard.objects.splice(idx, 1);
  if (obj.category === 'yard_power') {
    state.inventory.yardPower.push({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
      purchasedPrice: obj.purchasedPrice,
      purchasedAtMinutes: obj.purchasedAtMinutes,
      operatingHours: obj.operatingHours,
      repairsCount: obj.repairsCount,
      condition: obj.condition,
    });
  } else {
    state.inventory.decorations.push({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
      purchasedPrice: obj.purchasedPrice,
      purchasedAtMinutes: obj.purchasedAtMinutes,
      operatingHours: obj.operatingHours,
      repairsCount: obj.repairsCount,
    });
  }

  recalculatePowerDemand(state);
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'click' });
  return { ok: true };
}

export function toggleYardPowerEquipment(
  state: GameState,
  instanceId: string,
): boolean {
  const prop = getActiveProperty(state);
  if (!prop) return false;
  const obj = prop.yard.objects.find((o) => o.instanceId === instanceId && o.category === 'yard_power');
  if (!obj) return false;
  obj.enabled = !obj.enabled;
  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'click' });
  return true;
}

export function repairYardPowerEquipment(
  state: GameState,
  instanceId: string,
): { ok: boolean; cost?: number; error?: string } {
  const prop = getActiveProperty(state);
  if (!prop) return { ok: false, error: 'Active property not found.' };
  const obj = prop.yard.objects.find((o) => o.instanceId === instanceId && o.category === 'yard_power');
  if (!obj) return { ok: false, error: 'Power equipment not found.' };
  if (obj.condition >= 99.5) return { ok: false, error: 'Equipment is already at full condition.' };

  const def = POWER_EQUIPMENT_MAP[obj.definitionId];
  const missing = 100 - obj.condition;
  const cost = Math.max(5, Math.ceil((missing / 100) * (def?.price ?? 500) * 0.18));
  if (state.cash < cost) return { ok: false, error: 'Insufficient cash for repair.' };

  state.cash = Math.max(0, Number((state.cash - cost).toFixed(8)));
  recordExpense(state, 'repairs', cost);
  obj.condition = 100;
  obj.repairsCount += 1;
  evaluatePowerStatus(state);
  pushNotification(
    state,
    'Generator Serviced',
    `Restored ${def?.name ?? 'power equipment'} to 100% condition for $${cost}.`,
    'success',
    {
      titleKey: 'notif.genServicedTitle',
      messageKey: 'notif.genServicedMsg',
      messageVars: { name: def?.name ?? 'power equipment', cost },
    },
  );
  return { ok: true, cost };
}
