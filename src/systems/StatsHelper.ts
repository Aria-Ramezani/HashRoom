import {
  createZeroExpensesByCategory,
  createZeroRevenueBySource,
} from '../game/GameState';
import type {
  ExpensesByCategory,
  GameState,
  RevenueBySource,
} from '../types/game';

/**
 * Ensures stats revenue/expense breakdown objects exist on older or migrated states.
 */
export function ensureStatsBreakdowns(state: GameState): {
  revenueBySource: RevenueBySource;
  expensesByCategory: ExpensesByCategory;
} {
  if (!state.stats.revenueBySource) {
    state.stats.revenueBySource = createZeroRevenueBySource();
  }
  if (!state.stats.expensesByCategory) {
    state.stats.expensesByCategory = createZeroExpensesByCategory();
  }
  if (
    typeof state.stats.totalMoneySpent !== 'number' ||
    !Number.isFinite(state.stats.totalMoneySpent)
  ) {
    state.stats.totalMoneySpent = 0;
  }
  return {
    revenueBySource: state.stats.revenueBySource,
    expensesByCategory: state.stats.expensesByCategory,
  };
}

/**
 * Records revenue/profit into a specific Career breakdown bucket.
 */
export function recordRevenue(
  state: GameState,
  source: keyof RevenueBySource,
  amountUsd: number,
  options?: { addToTotalEarned?: boolean; addToDailyRevenue?: boolean },
): void {
  if (!Number.isFinite(amountUsd) || amountUsd === 0) return;
  const { revenueBySource } = ensureStatsBreakdowns(state);
  revenueBySource[source] = Number((revenueBySource[source] + amountUsd).toFixed(8));

  if (options?.addToTotalEarned && amountUsd > 0) {
    state.stats.totalMoneyEarned = Number(
      (state.stats.totalMoneyEarned + amountUsd).toFixed(8),
    );
  }
  if (options?.addToDailyRevenue && amountUsd > 0) {
    state.stats.currentDayRevenue = Number(
      (state.stats.currentDayRevenue + amountUsd).toFixed(8),
    );
    if (state.stats.currentDayRevenue > state.stats.highestDailyRevenue) {
      state.stats.highestDailyRevenue = state.stats.currentDayRevenue;
    }
  }
}

/**
 * Records an expenditure into a Career expense category and updates totalMoneySpent.
 */
export function recordExpense(
  state: GameState,
  category: keyof ExpensesByCategory,
  amountUsd: number,
): void {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return;
  const { expensesByCategory } = ensureStatsBreakdowns(state);
  expensesByCategory[category] = Number(
    (expensesByCategory[category] + amountUsd).toFixed(8),
  );
  state.stats.totalMoneySpent = Number(
    ((state.stats.totalMoneySpent ?? 0) + amountUsd).toFixed(8),
  );
}
