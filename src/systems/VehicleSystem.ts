import { PROPERTY_MAP } from '../data/properties';
import { VEHICLE_MAP } from '../data/vehicles';
import { eventBus } from '../game/EventBus';
import { generateId } from '../game/GameState';
import type { GameState, OwnedVehicle, PropertyInstance } from '../types/game';
import { pushNotification } from './NotificationSystem';
import { getActiveProperty, getHighestOwnedPropertyTier, recomputePlayerLevel } from './PropertySystem';
import { calculateResaleQuote } from './SellingSystem';
import { recordExpense } from './StatsHelper';

function findAvailableParkingSlot(
  prop: PropertyInstance,
): number | null {
  for (const slot of prop.yard.parkingSlots) {
    if (!slot.vehicleInstanceId) return slot.slotIndex;
  }
  return null;
}

/**
 * Purchases a car or helicopter, verifying level, property tier, parking/helipad capacity, and cash.
 */
export function buyVehicle(
  state: GameState,
  vehicleDefId: string,
): { ok: boolean; vehicle?: OwnedVehicle; error?: string } {
  const def = VEHICLE_MAP[vehicleDefId];
  if (!def) return { ok: false, error: 'Unknown vehicle.' };

  recomputePlayerLevel(state);
  if ((state.playerLevel ?? 1) < def.requiredLevel) {
    return { ok: false, error: `Requires Player Level ${def.requiredLevel}.` };
  }

  const maxTier = getHighestOwnedPropertyTier(state);
  if (maxTier < def.requiredPropertyTier) {
    return {
      ok: false,
      error: `Requires Property Tier ${def.requiredPropertyTier}+.`,
    };
  }

  if (state.cash < def.price) {
    return { ok: false, error: 'Insufficient cash.' };
  }

  // Check parking or helipad availability across owned properties (prefer active property)
  const activeProp = getActiveProperty(state);
  const candidates = [
    ...(activeProp ? [activeProp] : []),
    ...state.properties.filter((p) => p.instanceId !== activeProp?.instanceId),
  ];

  let targetProp: PropertyInstance | undefined;
  let targetSlotIndex: number | null = null;

  if (def.category === 'helicopter') {
    for (const p of candidates) {
      const pDef = PROPERTY_MAP[p.definitionId];
      if (pDef?.hasHelipad && p.yard.helipad && !p.yard.helipad.helicopterInstanceId) {
        targetProp = p;
        targetSlotIndex = 0;
        break;
      }
    }
    if (!targetProp) {
      return {
        ok: false,
        error: 'Helicopters require an available Helipad at Property 4 (Industrial Warehouse) or Property 5 (Corporate Campus).',
      };
    }
  } else {
    for (const p of candidates) {
      const freeSlot = findAvailableParkingSlot(p);
      if (freeSlot !== null) {
        targetProp = p;
        targetSlotIndex = freeSlot;
        break;
      }
    }
    if (!targetProp || targetSlotIndex === null) {
      return {
        ok: false,
        error: 'No empty car parking slot available on your properties. Upgrade your property for more parking.',
      };
    }
  }

  state.cash = Math.max(0, Number((state.cash - def.price).toFixed(8)));
  recordExpense(state, 'vehicles', def.price);
  const instanceId = generateId('veh');
  const vehicle: OwnedVehicle = {
    instanceId,
    definitionId: def.id,
    category: def.category,
    purchasedPrice: def.price,
    purchasedAtMinutes: state.time.totalMinutes,
    parkedPropertyId: targetProp.instanceId,
    parkedSlotIndex: targetSlotIndex,
  };

  if (def.category === 'helicopter' && targetProp.yard.helipad) {
    targetProp.yard.helipad.helicopterInstanceId = instanceId;
  } else if (targetSlotIndex !== null) {
    const slot = targetProp.yard.parkingSlots.find((s) => s.slotIndex === targetSlotIndex);
    if (slot) slot.vehicleInstanceId = instanceId;
  }

  state.vehicles.push(vehicle);
  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Vehicle Purchased!',
    `${def.name} has been delivered and parked at ${targetProp.name}.`,
    'success',
    {
      titleKey: 'notif.vehBoughtTitle',
      messageKey: 'notif.vehBoughtMsg',
      messageVars: {
        name: `veh.${def.id}`,
        prop: `prop.${targetProp.definitionId}`,
      },
    },
  );
  return { ok: true, vehicle };
}

/**
 * Parks or relocates an owned vehicle to the target property's parking bay or helipad.
 */
export function parkVehicleAtProperty(
  state: GameState,
  vehicleInstanceId: string,
  propertyId: string,
): { ok: boolean; error?: string } {
  const veh = state.vehicles.find((v) => v.instanceId === vehicleInstanceId);
  if (!veh) return { ok: false, error: 'Vehicle not found.' };

  const targetProp = state.properties.find((p) => p.instanceId === propertyId);
  if (!targetProp) return { ok: false, error: 'Property not found.' };
  const targetDef = PROPERTY_MAP[targetProp.definitionId];

  if (veh.category === 'helicopter') {
    if (!targetDef?.hasHelipad || !targetProp.yard.helipad) {
      return {
        ok: false,
        error: 'Helicopter parking is only allowed at Property 4 (Industrial Warehouse) or Property 5 (Corporate Campus).',
      };
    }
    if (
      targetProp.yard.helipad.helicopterInstanceId &&
      targetProp.yard.helipad.helicopterInstanceId !== veh.instanceId
    ) {
      return { ok: false, error: 'Helipad is already occupied.' };
    }
  } else {
    const slotIdx = findAvailableParkingSlot(targetProp);
    if (slotIdx === null) {
      return { ok: false, error: 'No free car parking slots at this property.' };
    }
  }

  // Unpark from previous property cleanly
  if (veh.parkedPropertyId) {
    const prevProp = state.properties.find((p) => p.instanceId === veh.parkedPropertyId);
    if (prevProp) {
      if (veh.category === 'helicopter' && prevProp.yard.helipad?.helicopterInstanceId === veh.instanceId) {
        prevProp.yard.helipad.helicopterInstanceId = null;
      }
      for (const s of prevProp.yard.parkingSlots) {
        if (s.vehicleInstanceId === veh.instanceId) s.vehicleInstanceId = null;
      }
    }
  }

  if (veh.category === 'helicopter' && targetProp.yard.helipad) {
    targetProp.yard.helipad.helicopterInstanceId = veh.instanceId;
    veh.parkedPropertyId = targetProp.instanceId;
    veh.parkedSlotIndex = 0;
  } else {
    const freeSlot = findAvailableParkingSlot(targetProp)!;
    const slot = targetProp.yard.parkingSlots.find((s) => s.slotIndex === freeSlot)!;
    slot.vehicleInstanceId = veh.instanceId;
    veh.parkedPropertyId = targetProp.instanceId;
    veh.parkedSlotIndex = freeSlot;
  }

  return { ok: true };
}

/**
 * Sells an owned vehicle with resale depreciation and frees its parking bay / helipad.
 */
export function sellVehicle(
  state: GameState,
  vehicleInstanceId: string,
): { ok: boolean; salePrice?: number; error?: string } {
  const idx = state.vehicles.findIndex((v) => v.instanceId === vehicleInstanceId);
  if (idx < 0) return { ok: false, error: 'Vehicle not found.' };

  const veh = state.vehicles[idx];
  const def = VEHICLE_MAP[veh.definitionId];
  const ageHours = Math.max(0, (state.time.totalMinutes - veh.purchasedAtMinutes) / 60);
  const quote = calculateResaleQuote({
    originalPrice: veh.purchasedPrice,
    conditionPct: 95,
    operatingHours: ageHours * 0.25,
    repairsCount: 0,
    ageHours,
  });

  if (veh.parkedPropertyId) {
    const prop = state.properties.find((p) => p.instanceId === veh.parkedPropertyId);
    if (prop) {
      if (prop.yard.helipad?.helicopterInstanceId === veh.instanceId) {
        prop.yard.helipad.helicopterInstanceId = null;
      }
      for (const s of prop.yard.parkingSlots) {
        if (s.vehicleInstanceId === veh.instanceId) s.vehicleInstanceId = null;
      }
    }
  }

  state.vehicles.splice(idx, 1);
  state.cash = Number((state.cash + quote.salePrice).toFixed(8));
  eventBus.emit('sound:play', { key: 'sell' });
  pushNotification(
    state,
    'Vehicle Sold',
    `Sold ${def?.name ?? 'Vehicle'} for $${quote.salePrice.toFixed(2)}.`,
    'success',
    {
      titleKey: 'notif.vehSoldTitle',
      messageKey: 'notif.vehSoldMsg',
      messageVars: {
        name: def ? `veh.${def.id}` : '@t:vehicles.vehicleFallback',
        price: quote.salePrice.toFixed(2),
      },
    },
  );
  return { ok: true, salePrice: quote.salePrice };
}
