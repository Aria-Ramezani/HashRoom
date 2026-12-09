import { ACHIEVEMENT_MAP } from '../data/achievements';
import { CRYPTO_IDS } from '../data/cryptocurrencies';
import { eventBus } from '../game/EventBus';
import type { GameState } from '../types/game';
import { getMiningSummary } from './MiningSystem';
import { pushNotification } from './NotificationSystem';

/**
 * Evaluates all 8 achievements, unlocks newly met ones, awards cash,
 * pushes success notifications, and plays the achievement sound.
 */
export function checkAchievements(state: GameState): string[] {
  const unlocked = new Set(state.achievementsUnlocked);
  const newlyUnlocked: string[] = [];

  let totalMined = 0;
  let totalSold = 0;
  for (const coin of CRYPTO_IDS) {
    totalMined += state.stats.totalCoinsMined[coin] ?? 0;
    totalSold += state.stats.totalCoinsSold[coin] ?? 0;
  }

  const hasPlacedRack = state.floors.some((floor) =>
    floor.objects.some((obj) => obj.category === 'rack'),
  );

  const hasPaidBillOnTime = state.bills.some((bill) => bill.paid && !bill.overdue);
  const totalMachinesOwned = Object.keys(state.machinesById).length;
  const totalTrades = state.stats.totalTrades;
  const floorCount = state.floors.length;

  const checks: Record<string, boolean> = {
    first_hash: totalMined > 0,
    room_upgrade: hasPlacedRack,
    first_sale: totalSold > 0,
    electricity_survivor: hasPaidBillOnTime,
    growing_business: totalMachinesOwned >= 5,
    market_watcher: totalTrades >= 10,
    expansion: floorCount >= 2,
    mining_empire: getMiningSummary(state).totalHashrate >= 500,
  };

  for (const [id, met] of Object.entries(checks)) {
    if (!met || unlocked.has(id)) continue;

    const def = ACHIEVEMENT_MAP[id];
    if (!def) continue;

    unlocked.add(id);
    state.achievementsUnlocked.push(id);
    state.cash += def.rewardCash;
    newlyUnlocked.push(id);

    pushNotification(
      state,
      `Achievement: ${def.name}`,
      `${def.description} (+$${def.rewardCash} reward)`,
      'success',
    );
    eventBus.emit('sound:play', { key: 'achievement' });
  }

  return newlyUnlocked;
}
