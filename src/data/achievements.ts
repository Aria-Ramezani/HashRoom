import type { AchievementDefinition } from '../types/game';

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'first_hash',
    name: 'First Hash',
    description: 'Mine your first fraction of cryptocurrency.',
    rewardCash: 50,
    iconKey: 'ach_first_hash',
  },
  {
    id: 'room_upgrade',
    name: 'Room Upgrade',
    description: 'Own and place a mining rack in your facility.',
    rewardCash: 75,
    iconKey: 'ach_room_upgrade',
  },
  {
    id: 'first_sale',
    name: 'First Sale',
    description: 'Sell mined coins on the market for cash.',
    rewardCash: 100,
    iconKey: 'ach_first_sale',
  },
  {
    id: 'electricity_survivor',
    name: 'Electricity Survivor',
    description: 'Pay your first monthly electricity bill on time.',
    rewardCash: 150,
    iconKey: 'ach_electricity',
  },
  {
    id: 'growing_business',
    name: 'Growing Business',
    description: 'Own 5 mining machines across your operation.',
    rewardCash: 250,
    iconKey: 'ach_growing',
  },
  {
    id: 'market_watcher',
    name: 'Market Watcher',
    description: 'Complete 10 cryptocurrency trades on the market.',
    rewardCash: 300,
    iconKey: 'ach_market',
  },
  {
    id: 'expansion',
    name: 'Expansion',
    description: 'Purchase a second floor to expand your mining empire.',
    rewardCash: 500,
    iconKey: 'ach_expansion',
  },
  {
    id: 'mining_empire',
    name: 'Mining Empire',
    description: 'Reach 500 H/s total active hashrate.',
    rewardCash: 1200,
    iconKey: 'ach_empire',
  },
];

export const ACHIEVEMENT_MAP: Record<string, AchievementDefinition> = Object.fromEntries(
  ACHIEVEMENTS.map((achievement) => [achievement.id, achievement]),
);
