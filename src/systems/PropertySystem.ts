import { FLOOR_MAP, ROOM_UPGRADE_MAP } from '../data/floors';
import { PROPERTIES, PROPERTY_MAP } from '../data/properties';
import { eventBus } from '../game/EventBus';
import { createYardForProperty, generateId } from '../game/GameState';
import type {
  FloorInstance,
  GameState,
  PropertyInstance,
  PropertyTierId,
} from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';
import { getTotalBusinessValue } from './MarketSystem';
import { pushNotification } from './NotificationSystem';
import { recordExpense } from './StatsHelper';

export const EQUIPMENT_TRANSFER_FEE = 75;

/**
 * Builds a pure, read-only PropertyInstance for previewing an unowned property
 * without mutating GameState.
 */
export function createPreviewPropertyInstance(defId: PropertyTierId): PropertyInstance | null {
  const def = PROPERTY_MAP[defId];
  if (!def) return null;
  const firstFloorDef = FLOOR_MAP[def.defaultFloorDefId] ?? FLOOR_MAP.starter_room;
  const previewFloorId = `preview_floor_${def.id}`;
  const firstFloor: FloorInstance = {
    instanceId: previewFloorId,
    definitionId: firstFloorDef.id,
    name: `${def.name} — Floor 1`,
    width: firstFloorDef.width,
    height: firstFloorDef.height,
    doorX: 0,
    doorY: Math.floor(firstFloorDef.height / 2),
    panelX: 0,
    panelY: 1,
    objects: [],
    temperature: def.ambientTemp,
    upgrades: [],
    floorStyleId: def.tier >= 4 ? 'industrial_concrete' : def.tier >= 3 ? 'dark_tile' : 'classic_wood',
    wallpaperStyleId: def.tier >= 3 ? 'modern_office' : 'light_neutral',
  };

  return {
    instanceId: `preview_prop_${def.id}`,
    definitionId: def.id,
    name: def.name,
    floors: [firstFloor],
    activeFloorId: previewFloorId,
    yard: createYardForProperty(def),
    utilityCapacityWatts: def.baseUtilityWatts,
    unlockedAtMinutes: 0,
  };
}

/**
 * Returns all FloorInstances across every owned property (deduplicated, syncing state.floors).
 */
export function getAllOwnedFloors(state: GameState): FloorInstance[] {
  if (!state.properties || state.properties.length === 0) {
    return state.floors;
  }
  const seen = new Set<string>();
  const all: FloorInstance[] = [];
  for (const prop of state.properties) {
    for (const f of prop.floors) {
      if (!seen.has(f.instanceId)) {
        seen.add(f.instanceId);
        all.push(f);
      }
    }
  }
  return all;
}

export function getActiveProperty(state: GameState): PropertyInstance | undefined {
  return (
    state.properties?.find((p) => p.instanceId === state.activePropertyId) ??
    state.properties?.[0]
  );
}

/**
 * Computes player progression level (1..20) from Net Worth, trades, and achievements.
 */
export function recomputePlayerLevel(state: GameState): number {
  const netWorth = getTotalBusinessValue(state);
  const score =
    netWorth +
    state.stats.totalTrades * 150 +
    state.achievementsUnlocked.length * 1000 +
    Object.keys(state.machinesById).length * 400;

  const thresholds = [
    0,       // Lv 1
    3_500,   // Lv 2
    10_000,  // Lv 3
    28_000,  // Lv 4
    65_000,  // Lv 5
    150_000, // Lv 6
    350_000, // Lv 7
    750_000, // Lv 8
    1_600_000, // Lv 9
    3_500_000, // Lv 10
  ];

  let level = 1;
  for (let i = 1; i < thresholds.length; i++) {
    if (score >= thresholds[i]) level = i + 1;
  }
  if (score >= 3_500_000) {
    level = 10 + Math.min(10, Math.floor(Math.log2(score / 3_500_000)));
  }

  state.playerLevel = Math.max(state.playerLevel ?? 1, level);
  return state.playerLevel;
}

/**
 * Purchases a new property tier, preserving all existing owned properties and switching to the new one.
 */
export function buyProperty(
  state: GameState,
  propertyDefId: PropertyTierId,
): { ok: boolean; propertyId?: string; error?: string } {
  const def = PROPERTY_MAP[propertyDefId];
  if (!def) {
    return { ok: false, error: 'Unknown property definition.' };
  }

  if (state.properties.some((p) => p.definitionId === propertyDefId)) {
    return { ok: false, error: 'You already own this property.' };
  }

  recomputePlayerLevel(state);
  if ((state.playerLevel ?? 1) < def.requiredLevel) {
    return {
      ok: false,
      error: `Requires Player Level ${def.requiredLevel} (current: Lv. ${state.playerLevel}).`,
    };
  }

  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash to purchase this property.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'properties', def.price);

  const firstFloorDef = FLOOR_MAP[def.defaultFloorDefId] ?? FLOOR_MAP.starter_room;
  const firstFloor: FloorInstance = {
    instanceId: generateId('floor'),
    definitionId: firstFloorDef.id,
    name: `${def.name} — Floor 1`,
    width: firstFloorDef.width,
    height: firstFloorDef.height,
    doorX: 0,
    doorY: Math.floor(firstFloorDef.height / 2),
    panelX: 0,
    panelY: 1,
    objects: [],
    temperature: def.ambientTemp,
    upgrades: [],
    floorStyleId: def.tier >= 4 ? 'industrial_concrete' : def.tier >= 3 ? 'dark_tile' : 'classic_wood',
    wallpaperStyleId: def.tier >= 3 ? 'modern_office' : 'light_neutral',
  };

  const newProp: PropertyInstance = {
    instanceId: generateId('prop'),
    definitionId: def.id,
    name: def.name,
    floors: [firstFloor],
    activeFloorId: firstFloor.instanceId,
    yard: createYardForProperty(def),
    utilityCapacityWatts: def.baseUtilityWatts,
    unlockedAtMinutes: state.time.totalMinutes,
  };

  state.properties.push(newProp);
  switchActiveProperty(state, newProp.instanceId);

  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Property Acquired!',
    `Purchased ${def.name} (${def.yardWidth}x${def.yardHeight} yard, ${(def.baseUtilityWatts / 1000).toFixed(0)} kW utility).`,
    'success',
    {
      titleKey: 'notif.propAcquiredTitle',
      messageKey: 'notif.propAcquiredMsg',
      messageVars: {
        name: `prop.${def.id}`,
        w: def.yardWidth,
        h: def.yardHeight,
        kw: (def.baseUtilityWatts / 1000).toFixed(0),
      },
    },
  );

  return { ok: true, propertyId: newProp.instanceId };
}

/**
 * Switches the active owned property while preserving every property's layout,
 * yard equipment, electricity systems, employees, and vehicles.
 */
export function switchActiveProperty(
  state: GameState,
  propertyInstanceId: string,
): boolean {
  const target = state.properties.find((p) => p.instanceId === propertyInstanceId);
  if (!target) return false;

  // Save current active floor reference on the previously active property
  const prev = getActiveProperty(state);
  if (prev) {
    prev.activeFloorId = state.activeFloorId;
  }

  state.activePropertyId = target.instanceId;
  state.floors = target.floors;
  state.activeFloorId = target.floors.some((f) => f.instanceId === target.activeFloorId)
    ? target.activeFloorId
    : target.floors[0].instanceId;
  state.electricity.utilityCapacityWatts = target.utilityCapacityWatts;

  recalculatePowerDemand(state);
  evaluatePowerStatus(state);

  eventBus.emit('property:changed', { propertyId: target.instanceId });
  eventBus.emit('floor:changed', { floorId: state.activeFloorId });
  return true;
}

/**
 * Purchases a new floor on the active property, enforcing maxFloors (Starter House = 3 max).
 */
export function buyFloor(
  state: GameState,
  floorDefId: string,
): { ok: boolean; floorId?: string; error?: string } {
  const def = FLOOR_MAP[floorDefId];
  if (!def) {
    return { ok: false, error: 'Unknown floor definition.' };
  }

  const activeProp = getActiveProperty(state);
  const propDef = activeProp ? PROPERTY_MAP[activeProp.definitionId] : PROPERTY_MAP.starter_house;
  if (activeProp && activeProp.floors.length >= propDef.maxFloors) {
    return {
      ok: false,
      error: `Maximum ${propDef.maxFloors} floors reached for ${propDef.name}. Purchase a larger property to expand further.`,
    };
  }

  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash to purchase this floor.' };
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'properties', def.price);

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
    floorStyleId: def.id === 'starter_room' ? 'classic_wood' : 'industrial_concrete',
    wallpaperStyleId: def.id === 'starter_room' ? 'light_neutral' : 'dark_industrial',
  };

  if (activeProp) {
    activeProp.floors.push(newFloor);
    activeProp.activeFloorId = newFloor.instanceId;
    state.floors = activeProp.floors;
  } else {
    state.floors.push(newFloor);
  }
  state.activeFloorId = newFloor.instanceId;

  eventBus.emit('floor:changed', { floorId: newFloor.instanceId });
  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'New Floor Purchased',
    `Acquired ${def.name} (${def.width}x${def.height}).`,
    'success',
    {
      titleKey: 'notif.floorBoughtTitle',
      messageKey: 'notif.floorBoughtMsg',
      messageVars: { name: `flr.${def.id}`, w: def.width, h: def.height },
    },
  );

  return { ok: true, floorId: newFloor.instanceId };
}

/**
 * Switches the active floor on the active property.
 */
export function switchFloor(state: GameState, floorId: string): boolean {
  const exists = state.floors.some((f) => f.instanceId === floorId);
  if (!exists) return false;

  state.activeFloorId = floorId;
  const activeProp = getActiveProperty(state);
  if (activeProp) {
    activeProp.activeFloorId = floorId;
  }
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
  const floor = getAllOwnedFloors(state).find((f) => f.instanceId === floorId);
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

  state.cash = Math.max(0, Number((state.cash - upgrade.price).toFixed(8)));
  recordExpense(state, 'properties', upgrade.price);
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
    {
      titleKey: 'notif.roomUpgradedTitle',
      messageKey: 'notif.roomUpgradedMsg',
      messageVars: { name: `upg.${upgrade.id}`, floor: floor.name },
    },
  );

  return { ok: true };
}

/**
 * Explicitly transfers a placed object (and any machines inside a rack) from one
 * owned property into inventory for deployment on the target property for a moving fee.
 */
export function transferEquipmentToInventoryWithFee(
  state: GameState,
  sourcePropertyId: string,
  objectInstanceId: string,
): { ok: boolean; fee: number; error?: string } {
  const prop = state.properties.find((p) => p.instanceId === sourcePropertyId);
  if (!prop) return { ok: false, fee: 0, error: 'Source property not found.' };
  if (state.cash < EQUIPMENT_TRANSFER_FEE) {
    return { ok: false, fee: EQUIPMENT_TRANSFER_FEE, error: 'Insufficient cash for transfer fee.' };
  }

  for (const floor of prop.floors) {
    const idx = floor.objects.findIndex((o) => o.instanceId === objectInstanceId);
    if (idx >= 0) {
      const [obj] = floor.objects.splice(idx, 1);
      state.cash = Math.max(0, Number((state.cash - EQUIPMENT_TRANSFER_FEE).toFixed(8)));
      recordExpense(state, 'properties', EQUIPMENT_TRANSFER_FEE);

      if (obj.category === 'rack') {
        for (const mId of obj.slots ?? []) {
          if (!mId) continue;
          const m = state.machinesById[mId];
          if (m && !state.inventory.machines.some((im) => im.instanceId === mId)) {
            state.inventory.machines.push(m);
          }
        }
        state.inventory.racks.push({
          instanceId: obj.instanceId,
          definitionId: obj.definitionId,
          purchasedPrice: obj.purchasedPrice,
          purchasedAtMinutes: obj.purchasedAtMinutes,
          operatingHours: obj.operatingHours,
          repairsCount: obj.repairsCount,
        });
      } else if (obj.category === 'cooling') {
        state.inventory.cooling.push({
          instanceId: obj.instanceId,
          definitionId: obj.definitionId,
          purchasedPrice: obj.purchasedPrice,
          purchasedAtMinutes: obj.purchasedAtMinutes,
        });
      } else if (obj.category === 'workstation') {
        if (obj.assignedEmployeeId) {
          const emp = state.employees.find((e) => e.instanceId === obj.assignedEmployeeId);
          if (emp) emp.workstationId = null;
        }
        state.inventory.workstations.push({
          instanceId: obj.instanceId,
          definitionId: obj.definitionId,
          purchasedPrice: obj.purchasedPrice,
          purchasedAtMinutes: obj.purchasedAtMinutes,
        });
      } else if (obj.category === 'wall_decor') {
        state.inventory.wallDecor.push({
          instanceId: obj.instanceId,
          definitionId: obj.definitionId,
          purchasedPrice: obj.purchasedPrice,
          purchasedAtMinutes: obj.purchasedAtMinutes,
        });
      } else {
        state.inventory.decorations.push({
          instanceId: obj.instanceId,
          definitionId: obj.definitionId,
          purchasedPrice: obj.purchasedPrice,
          purchasedAtMinutes: obj.purchasedAtMinutes,
        });
      }

      recalculatePowerDemand(state);
      evaluatePowerStatus(state);
      return { ok: true, fee: EQUIPMENT_TRANSFER_FEE };
    }
  }

  return { ok: false, fee: 0, error: 'Equipment not found on source property.' };
}

export function getHighestOwnedPropertyTier(state: GameState): number {
  let maxTier = 1;
  for (const prop of state.properties ?? []) {
    const def = PROPERTY_MAP[prop.definitionId];
    if (def && def.tier > maxTier) maxTier = def.tier;
  }
  return maxTier;
}

export function getPropertyCatalog(): typeof PROPERTIES {
  return PROPERTIES;
}
