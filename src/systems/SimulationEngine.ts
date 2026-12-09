import { TIME_CONFIG } from '../data/balance';
import { eventBus } from '../game/EventBus';
import { advanceTimeBy10Minutes } from '../game/GameClock';
import type { GameState } from '../types/game';
import { checkAchievements } from './AchievementSystem';
import { checkOverdueBills, generateMonthlyBill } from './BillingSystem';
import { tickElectricity } from './ElectricitySystem';
import { tickHunger } from './HungerSystem';
import { tickMarket } from './MarketSystem';
import { tickMining } from './MiningSystem';
import { tickTemperature } from './TemperatureSystem';

const HOURS_PER_10_MIN_TICK = 1 / 6;
const accumulatorByState = new WeakMap<GameState, number>();

/**
 * Advances the simulation by realDeltaSeconds according to state.time.speed.
 * Processes discrete 10-minute ticks (1 real sec = 10 game mins at 1x).
 */
export function stepSimulation(
  state: GameState,
  realDeltaSeconds: number,
): void {
  if (!Number.isFinite(realDeltaSeconds) || realDeltaSeconds <= 0) return;

  state.stats.totalRealSecondsPlayed += realDeltaSeconds;

  if (state.time.speed === 0) return;

  const prevAccum = accumulatorByState.get(state) ?? 0;
  let accum = prevAccum + realDeltaSeconds * state.time.speed;

  const stepThreshold = TIME_CONFIG.realSecondsPerGame10Minutes;
  let ticked = false;

  while (accum >= stepThreshold) {
    accum -= stepThreshold;
    ticked = true;

    const prevMonth = state.time.month;
    const prevYear = state.time.year;
    const { time, dayChanged, monthChanged } = advanceTimeBy10Minutes(
      state.time,
    );
    state.time = time;

    if (monthChanged) {
      generateMonthlyBill(state, prevMonth, prevYear);
    }

    if (dayChanged) {
      state.stats.currentDayRevenue = 0;
      checkOverdueBills(state);
    }

    tickElectricity(state, HOURS_PER_10_MIN_TICK);
    tickTemperature(state, HOURS_PER_10_MIN_TICK);
    tickMining(state, HOURS_PER_10_MIN_TICK);
    tickHunger(state, HOURS_PER_10_MIN_TICK);
    tickMarket(state, HOURS_PER_10_MIN_TICK, true);
    checkAchievements(state);

    eventBus.emit('time:tick', state.time);
  }

  accumulatorByState.set(state, accum);

  if (ticked) {
    eventBus.emit('state:changed', state);
  }
}
