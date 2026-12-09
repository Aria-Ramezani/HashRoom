import { ELECTRICITY_CONFIG, TIME_CONFIG } from '../data/balance';
import { COOLING_MAP } from '../data/cooling';
import { CONTRACT_MAP, ROOM_UPGRADE_MAP } from '../data/floors';
import { MACHINE_MAP } from '../data/machines';
import { eventBus } from '../game/EventBus';
import type { GameState } from '../types/game';
import { pushNotification } from './NotificationSystem';

/**
 * Sums powerWatts of all enabled machines inside placed racks across all floors
 * (accounting for upgrade_wiring efficiency bonus per floor) plus all enabled
 * cooling units across all floors. Updates state.electricity.currentDemandWatts.
 */
export function recalculatePowerDemand(state: GameState): number {
  let totalWatts = 0;

  for (const floor of state.floors) {
    let wiringBonus = 0;
    for (const upgradeId of floor.upgrades) {
      const upgrade = ROOM_UPGRADE_MAP[upgradeId];
      if (upgrade?.effectType === 'wiring') {
        wiringBonus += upgrade.effectValue;
      }
    }
    const floorPowerMultiplier = Math.max(0.5, 1 - wiringBonus);

    for (const obj of floor.objects) {
      if (obj.category === 'rack' && obj.slots) {
        for (const machineId of obj.slots) {
          if (!machineId) continue;
          const machine = state.machinesById[machineId];
          if (!machine || !machine.enabled || machine.durability <= 0) continue;
          const def = MACHINE_MAP[machine.definitionId];
          if (def) {
            totalWatts += def.powerWatts * floorPowerMultiplier;
          }
        }
      } else if (obj.category === 'cooling' && obj.enabled !== false) {
        const def = COOLING_MAP[obj.definitionId];
        if (def) {
          totalWatts += def.powerWatts;
        }
      }
    }
  }

  state.electricity.currentDemandWatts = Math.round(totalWatts);
  return state.electricity.currentDemandWatts;
}

/**
 * Evaluates current power status based on unpaid-bill disconnection,
 * capacity overload, and breaker state.
 */
export function evaluatePowerStatus(state: GameState): void {
  if (state.electricity.disconnectedForUnpaidBill) {
    state.electricity.status = 'DISCONNECTED';
    return;
  }

  if (state.electricity.currentDemandWatts > state.electricity.capacityWatts) {
    const wasTripped = state.electricity.breakerTripped;
    state.electricity.breakerTripped = true;
    state.electricity.status = 'OVERLOADED';

    if (!wasTripped) {
      pushNotification(
        state,
        'Breaker Tripped!',
        'Power demand exceeds your contract capacity. Disable equipment or upgrade your contract, then reset the breaker.',
        'danger',
      );
    }
    return;
  }

  if (state.electricity.breakerTripped) {
    state.electricity.status = 'OVERLOADED';
    return;
  }

  state.electricity.status = 'ONLINE';
}

/**
 * Resets a tripped circuit breaker if demand no longer exceeds capacity.
 */
export function resetBreaker(state: GameState): { ok: boolean; error?: string } {
  if (state.electricity.disconnectedForUnpaidBill) {
    return { ok: false, error: 'Power is disconnected due to unpaid bills.' };
  }

  recalculatePowerDemand(state);
  if (state.electricity.currentDemandWatts > state.electricity.capacityWatts) {
    return {
      ok: false,
      error: 'Demand still exceeds capacity. Turn off equipment or upgrade your contract.',
    };
  }

  state.electricity.breakerTripped = false;
  state.electricity.status = 'ONLINE';
  eventBus.emit('sound:play', { key: 'click' });
  return { ok: true };
}

/**
 * Upgrades the player's electricity contract, deducting the fee and updating capacity.
 */
export function upgradeContract(
  state: GameState,
  contractId: string,
): { ok: boolean; error?: string } {
  const contract = CONTRACT_MAP[contractId];
  if (!contract) {
    return { ok: false, error: 'Invalid electricity contract.' };
  }

  if (state.electricity.contractId === contractId) {
    return { ok: false, error: 'You are already on this electricity contract.' };
  }

  if (state.cash < contract.price) {
    return { ok: false, error: 'Insufficient cash for this contract upgrade.' };
  }

  state.cash = Math.max(0, state.cash - contract.price);
  state.electricity.contractId = contract.id;
  state.electricity.capacityWatts = contract.capacityWatts;

  if (
    state.electricity.breakerTripped &&
    state.electricity.currentDemandWatts <= state.electricity.capacityWatts
  ) {
    state.electricity.breakerTripped = false;
  }

  evaluatePowerStatus(state);
  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Power Contract Upgraded',
    `Switched to ${contract.name} (${(contract.capacityWatts / 1000).toFixed(0)} kW).`,
    'success',
  );

  return { ok: true };
}

/**
 * Returns estimated daily electricity usage cost in USD at current demand.
 */
export function getEstimatedDailyCost(state: GameState): number {
  if (state.electricity.status !== 'ONLINE') {
    return 0;
  }
  return (
    (state.electricity.currentDemandWatts / 1000) *
    24 *
    ELECTRICITY_CONFIG.ratePerKwh
  );
}

/**
 * Returns estimated monthly electricity bill in USD (projected 30-day usage + fixed fee).
 */
export function getEstimatedMonthlyBill(state: GameState): number {
  const contract = CONTRACT_MAP[state.electricity.contractId];
  const fixedFee = contract ? contract.monthlyFixedFee : 0;
  return getEstimatedDailyCost(state) * TIME_CONFIG.daysPerMonth + fixedFee;
}

/**
 * Advances electricity consumption for the elapsed hours if power is ONLINE.
 */
export function tickElectricity(state: GameState, hoursElapsed: number): void {
  if (!Number.isFinite(hoursElapsed) || hoursElapsed <= 0) return;
  recalculatePowerDemand(state);
  evaluatePowerStatus(state);

  if (state.electricity.status === 'ONLINE') {
    state.electricity.currentMonthKwh = Math.max(
      0,
      state.electricity.currentMonthKwh +
        (state.electricity.currentDemandWatts / 1000) * hoursElapsed,
    );
  }
}
