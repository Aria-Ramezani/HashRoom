import { SURVIVAL_CONFIG } from '../data/balance';
import { FOOD_MAP } from '../data/foods';
import { eventBus } from '../game/EventBus';
import type { GameState } from '../types/game';
import { pushNotification } from './NotificationSystem';
import { recordExpense } from './StatsHelper';

/**
 * Advances hunger decay, starvation health loss, well-fed health regeneration,
 * and emergency recovery if health reaches 0.
 */
export function tickHunger(state: GameState, hoursElapsed: number): void {
  if (!Number.isFinite(hoursElapsed) || hoursElapsed <= 0) return;
  const prevHunger = state.hunger;
  state.hunger = Math.max(
    0,
    state.hunger - SURVIVAL_CONFIG.hungerDecayPerHour * hoursElapsed,
  );

  if (
    prevHunger >= SURVIVAL_CONFIG.lowHungerThreshold &&
    state.hunger < SURVIVAL_CONFIG.lowHungerThreshold
  ) {
    pushNotification(
      state,
      'Low Hunger',
      'You are getting hungry! Eat food from your inventory to avoid health loss.',
      'warning',
      {
        titleKey: 'notif.lowHungerTitle',
        messageKey: 'notif.lowHungerMsg',
      },
    );
  }

  if (state.hunger <= 0) {
    state.health = Math.max(
      0,
      state.health -
        SURVIVAL_CONFIG.healthDecayWhenStarvingPerHour * hoursElapsed,
    );
  } else if (state.hunger > 50 && state.health < 100) {
    state.health = Math.min(
      100,
      state.health +
        SURVIVAL_CONFIG.healthRegenWhenWellFedPerHour * hoursElapsed,
    );
  }

  if (state.health <= 0) {
    const cost = Math.min(state.cash, SURVIVAL_CONFIG.emergencyRecoveryCost);
    state.cash = Math.max(
      0,
      state.cash - SURVIVAL_CONFIG.emergencyRecoveryCost,
    );
    recordExpense(state, 'foodAndMedical', cost);
    state.hunger = SURVIVAL_CONFIG.emergencyHungerRestore;
    state.health = SURVIVAL_CONFIG.emergencyHealthRestore;

    pushNotification(
      state,
      'Emergency Recovery',
      `You collapsed from exhaustion! Emergency medical fee: $${cost.toFixed(0)}.`,
      'danger',
      {
        titleKey: 'notif.emergencyRecoveryTitle',
        messageKey: 'notif.emergencyRecoveryMsg',
        messageVars: { cost: cost.toFixed(0) },
      },
    );

    eventBus.emit('gameover:recovery', {
      cost,
      hungerRestored: SURVIVAL_CONFIG.emergencyHungerRestore,
      healthRestored: SURVIVAL_CONFIG.emergencyHealthRestore,
    });
  }
}

/**
 * Consumes one unit of food from inventory, restoring hunger and health.
 */
export function consumeFood(
  state: GameState,
  foodId: string,
): { ok: boolean; error?: string } {
  const count = state.inventory.foods[foodId] ?? 0;
  if (count <= 0) {
    return { ok: false, error: 'You do not have this food in your inventory.' };
  }

  const def = FOOD_MAP[foodId];
  if (!def) {
    return { ok: false, error: 'Unknown food item.' };
  }

  const remaining = count - 1;
  if (remaining <= 0) {
    delete state.inventory.foods[foodId];
  } else {
    state.inventory.foods[foodId] = remaining;
  }

  state.hunger = Math.min(100, state.hunger + def.hungerRestore);
  state.health = Math.min(100, state.health + def.healthRestore);

  eventBus.emit('sound:play', { key: 'eat' });
  return { ok: true };
}
