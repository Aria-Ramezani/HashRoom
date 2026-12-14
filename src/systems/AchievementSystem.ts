import { ACHIEVEMENT_MAP } from '../data/achievements';
import { CRYPTO_IDS } from '../data/cryptocurrencies';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { eventBus } from '../game/EventBus';
import { generateId } from '../game/GameState';
import type { GameState, MachineInstance } from '../types/game';
import { getMiningSummary } from './MiningSystem';
import { pushNotification } from './NotificationSystem';
import { getAllOwnedFloors } from './PropertySystem';
import { recordRevenue } from './StatsHelper';

/**
 * Evaluates all achievements across all owned floors & properties, unlocks newly met ones,
 * awards cash and special bonus hardware (like the 0W Aether ZeroCore Z0), pushes notifications,
 * and plays the achievement sound.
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

  const allFloors = getAllOwnedFloors(state);
  const hasPlacedRack = allFloors.some((floor) =>
    floor.objects.some((obj) => obj.category === 'rack'),
  );

  const hasPaidBillOnTime = state.bills.some((bill) => bill.paid && !bill.overdue);
  const totalMachinesOwned = Math.max(
    Object.keys(state.machinesById).length,
    state.stats.totalMachinesPurchased ?? 0,
  );
  const totalTrades = state.stats.totalTrades;
  const floorCount = allFloors.length;
  const propCount = state.properties?.length ?? 1;
  const staffCount = state.employees?.length ?? 0;
  const hasAccountant = (state.employees ?? []).some((e) => e.role === 'accountant');
  const vehiclesCount = state.vehicles?.length ?? 0;

  let cleanRenewableWatts = 0;
  for (const prop of state.properties ?? []) {
    for (const yObj of prop.yard?.objects ?? []) {
      const def = POWER_EQUIPMENT_MAP[yObj.definitionId];
      if (def && (def.type === 'solar' || def.type === 'wind')) {
        cleanRenewableWatts += def.outputWatts;
      }
    }
  }

  const checks: Record<string, boolean> = {
    first_hash: totalMined > 0,
    room_upgrade: hasPlacedRack,
    first_sale: totalSold > 0,
    electricity_survivor: hasPaidBillOnTime,
    growing_business: totalMachinesOwned >= 5,
    market_watcher: totalTrades >= 10,
    expansion: floorCount >= 2,
    team_leader: staffCount >= 3,
    books_balanced: hasAccountant,
    clean_energy: cleanRenewableWatts >= 5000,
    mining_empire: getMiningSummary(state).totalHashrate >= 500,
    real_estate_mogul: propCount >= 3,
    fleet_collector: vehiclesCount >= 3,
    industrial_fleet_50: totalMachinesOwned >= 50,
    wealth_tycoon: state.stats.totalMoneyEarned >= 100_000,
    machines_150_legend: Object.keys(state.machinesById).length >= 150 || (state.stats.totalMachinesPurchased ?? 0) >= 150,
  };

  for (const [id, met] of Object.entries(checks)) {
    if (!met || unlocked.has(id)) continue;

    const def = ACHIEVEMENT_MAP[id];
    if (!def) continue;

    unlocked.add(id);
    state.achievementsUnlocked.push(id);
    state.cash = Number((state.cash + def.rewardCash).toFixed(8));
    recordRevenue(state, 'achievements', def.rewardCash, { addToTotalEarned: true });

    let grantedMachineMsg = '';
    if (def.rewardMachineDefId) {
      const mDef = MACHINE_MAP[def.rewardMachineDefId];
      if (mDef) {
        const instanceId = generateId('mach');
        const rewardMachine: MachineInstance = {
          instanceId,
          definitionId: mDef.id,
          enabled: true,
          durability: mDef.maxDurability,
          targetCoin: mDef.targetCoin,
          totalMined: 0,
          poolFeeRate: 0.01,
          overheated: false,
          purchasedPrice: mDef.price,
          purchasedAtMinutes: state.time.totalMinutes,
          operatingHours: 0,
          repairsCount: 0,
        };
        state.machinesById[instanceId] = rewardMachine;
        state.inventory.machines.push(rewardMachine);
        grantedMachineMsg = ` + Free ${mDef.name} (0W)!`;
      }
    }

    newlyUnlocked.push(id);

    pushNotification(
      state,
      `Achievement: ${def.name}`,
      `${def.description} (+$${def.rewardCash} reward${grantedMachineMsg})`,
      'success',
      {
        titleKey: 'notif.achUnlockedTitle',
        titleVars: { name: `ach.${def.id}` },
        messageKey: def.rewardMachineDefId ? 'notif.achUnlockedWithMachineMsg' : 'notif.achUnlockedMsg',
        messageVars: {
          desc: `achDesc.${def.id}`,
          cash: def.rewardCash,
          machine: def.rewardMachineDefId ? `mach.${def.rewardMachineDefId}` : '',
        },
      },
    );
    eventBus.emit('sound:play', { key: 'achievement' });
  }

  return newlyUnlocked;
}
